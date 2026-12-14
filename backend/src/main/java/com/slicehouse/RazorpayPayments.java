package com.slicehouse;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class RazorpayPayments {
    private final RazorpayGateway gateway;
    private final OrderService orders;
    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final ObjectMapper json;
    private final AuthRateLimits limits;

    RazorpayPayments(RazorpayGateway gateway, OrderService orders, JdbcTemplate database,
                     TransactionTemplate transactions, ObjectMapper json, AuthRateLimits limits) {
        this.gateway = gateway;
        this.orders = orders;
        this.database = database;
        this.transactions = transactions;
        this.json = json;
        this.limits = limits;
    }

    RazorpayGateway.Mode availableMode() {
        return gateway.enabled() ? gateway.mode() : null;
    }

    Object start(String email, UUID key, OrderController.Checkout checkout) {
        gateway.requireEnabled();
        var requestedMode = checkout.razorpayMode() == null ? RazorpayGateway.Mode.TEST : checkout.razorpayMode();
        requireMode(requestedMode);
        limits.check("razorpay-start", email, 50);
        if (checkout.fulfillment() == OrderController.Fulfillment.DINE_IN || checkout.expectedTotalPaise() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Review your delivery total before paying online.");
        }
        var placement = orders.place(email, key, checkout);
        String number = placement.receipt().orderNumber();
        var pending = transactions.execute(status -> {
            var order = owned(email, number, true);
            requireMode(order.mode());
            if (order.gatewayOrder() != null) return order;
            String gatewayOrder = gateway.createOrder(number, order.amount());
            database.update("UPDATE customer_order SET razorpay_order_id = ? WHERE id = ?", gatewayOrder, order.id());
            return new Pending(order.id(), number, order.amount(), gatewayOrder, null, order.mode());
        });
        if (pending.paymentId() != null) return orders.receipt(pending.id());
        if (placement.replayed()) {
            var captured = checkGateway(pending);
            if (captured.isPresent()) return captured.get();
        }
        return instructions(pending);
    }

    OrderService.Receipt check(String email, String number) {
        limits.check("razorpay-confirm", email, 80);
        var order = owned(email, number, false);
        if (order.paymentId() != null) return orders.receipt(order.id());
        gateway.requireEnabled();
        requireMode(order.mode());
        return checkGateway(order).orElseThrow(RetryablePayment::new);
    }

    Object resume(String email, String number) {
        limits.check("razorpay-confirm", email, 80);
        var order = owned(email, number, false);
        if (order.paymentId() != null) return orders.receipt(order.id());
        gateway.requireEnabled();
        requireMode(order.mode());
        var captured = checkGateway(order);
        return captured.isPresent() ? captured.get() : instructions(order);
    }

    private Optional<OrderService.Receipt> checkGateway(Pending order) {
        if (order.gatewayOrder() == null) throw awaitingCapture();
        var attempts = gateway.orderPayments(order.gatewayOrder());
        for (var payment : attempts) {
            if ("captured".equals(payment.status())) return Optional.of(complete(order, payment, null));
        }
        if (attempts.stream().anyMatch(payment -> !"failed".equals(payment.status()))) throw awaitingCapture();
        return Optional.empty();
    }

    private Instructions instructions(Pending pending) {
        return new Instructions(pending.number(), gateway.keyId(), pending.gatewayOrder(), pending.amount(),
                RazorpayGateway.CURRENCY, pending.mode());
    }

    OrderService.Receipt confirm(String email, String number, Confirmation confirmation) {
        gateway.requireEnabled();
        limits.check("razorpay-confirm", email, 80);
        var order = owned(email, number, false);
        requireMode(order.mode());
        if (order.gatewayOrder() == null || !order.gatewayOrder().equals(confirmation.orderId())
                || !RazorpayGateway.paymentId(confirmation.paymentId())
                || !gateway.checkoutSignature(order.gatewayOrder(), confirmation.paymentId(), confirmation.signature())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The Razorpay checkout signature could not be verified.");
        }
        if (confirmation.paymentId().equals(order.paymentId())) return orders.receipt(order.id());
        return complete(order, gateway.payment(confirmation.paymentId()), null);
    }

    void webhook(byte[] body, String signature, String eventId) {
        if (!gateway.webhookSignature(body, signature)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "The Razorpay webhook signature could not be verified.");
        }
        if (eventId == null || !eventId.matches("[A-Za-z0-9_-]{1,128}")) throw invalidEvent();
        if (processed(eventId)) return;
        try {
            var event = json.readTree(body);
            if (event == null || !event.isObject()) throw invalidEvent();
            if (!"payment.captured".equals(event.path("event").asText())) return;
            var payment = event.path("payload").path("payment").path("entity");
            String orderId = payment.path("order_id").asText();
            String paymentId = payment.path("id").asText();
            if (!RazorpayGateway.orderId(orderId) || !RazorpayGateway.paymentId(paymentId)) throw invalidEvent();
            var order = find("razorpay_order_id = ? AND razorpay_mode = ?", orderId, gateway.mode().name());
            if (order.isPresent()) {
                // Check the current gateway record rather than relying on a possibly delayed snapshot.
                complete(order.get(), gateway.payment(paymentId), eventId);
            }
        } catch (IOException malformed) {
            throw invalidEvent();
        }
    }

    private OrderService.Receipt complete(Pending order, RazorpayGateway.GatewayPayment payment, String eventId) {
        if (!order.gatewayOrder().equals(payment.orderId()) || !RazorpayGateway.paymentId(payment.id())
                || payment.amount() != order.amount() || !RazorpayGateway.CURRENCY.equals(payment.currency())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The Razorpay payment does not match this order.");
        }
        if (!"captured".equals(payment.status())) throw awaitingCapture();
        if (payment.amountRefunded() == null || payment.amountRefunded() != 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment requires a refund status review.");
        }
        return transactions.execute(status -> {
            var current = find("id = ? FOR UPDATE", order.id()).orElseThrow();
            if (current.paymentId() == null) {
                database.update("UPDATE customer_order SET razorpay_payment_id = ?, placed_at = CURRENT_TIMESTAMP WHERE id = ?",
                        payment.id(), current.id());
                orders.queueConfirmation(current.id());
            } else if (!current.paymentId().equals(payment.id())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Another payment already confirmed this order.");
            }
            if (eventId != null && !processed(eventId)) {
                database.update("INSERT INTO razorpay_webhook_event (id) VALUES (?)", eventId);
            }
            return orders.receipt(current.id());
        });
    }

    private boolean processed(String eventId) {
        return database.queryForObject("SELECT COUNT(*) FROM razorpay_webhook_event WHERE id = ?", Long.class, eventId) > 0;
    }

    private Pending owned(String email, String number, boolean lock) {
        return find("order_number = ? AND customer_id = (SELECT id FROM customer_account WHERE email = ?)"
                + (lock ? " FOR UPDATE" : ""), number, email).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment order not found."));
    }

    private Optional<Pending> find(String condition, Object... values) {
        return database.query("""
                SELECT id, order_number, total_paise, razorpay_order_id, razorpay_payment_id, razorpay_mode
                FROM customer_order WHERE payment = 'RAZORPAY' AND
                """ + condition, (row, index) -> new Pending(row.getLong(1), row.getString(2), row.getLong(3),
                        row.getString(4), row.getString(5), RazorpayGateway.Mode.valueOf(row.getString(6))), values)
                .stream().findFirst();
    }

    private void requireMode(RazorpayGateway.Mode mode) {
        if (mode != gateway.mode()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The Razorpay mode changed. Reopen checkout to review your payment options.");
        }
    }

    private static ResponseStatusException awaitingCapture() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Razorpay hasn’t confirmed this payment yet. Check its status again in a moment.");
    }

    static final class RetryablePayment extends ResponseStatusException {
        RetryablePayment() {
            super(HttpStatus.CONFLICT, "Razorpay has no completed or active payment for this order. You can resume the same payment.");
        }
    }

    private static ResponseStatusException invalidEvent() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid Razorpay event.");
    }

    record Instructions(String pendingOrder, String keyId, String razorpayOrderId, long amount, String currency,
                        RazorpayGateway.Mode razorpayMode) {}
    record Confirmation(@JsonProperty("razorpay_order_id") String orderId,
                        @JsonProperty("razorpay_payment_id") String paymentId,
                        @JsonProperty("razorpay_signature") String signature) {}
    private record Pending(long id, String number, long amount, String gatewayOrder, String paymentId, RazorpayGateway.Mode mode) {}
}
