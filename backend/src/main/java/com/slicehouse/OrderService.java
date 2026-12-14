package com.slicehouse;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.LocalDate;
import java.time.MonthDay;
import java.time.ZoneId;
import java.time.DayOfWeek;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.Collections;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.IntStream;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ArgumentPreparedStatementSetter;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class OrderService {
    private static final int PAGE_SIZE = 10;
    private final JdbcTemplate database;
    private final OrderCatalog catalog;
    private final ObjectMapper mapper;
    private final AuthRateLimits limits;
    private final OrderDestination destinations;
    private final RazorpayGateway gateway;

    OrderService(JdbcTemplate database, OrderCatalog catalog, ObjectMapper mapper, AuthRateLimits limits,
                 OrderDestination destinations, RazorpayGateway gateway) {
        this.database = database;
        this.catalog = catalog;
        this.mapper = mapper;
        this.limits = limits;
        this.destinations = destinations;
        this.gateway = gateway;
    }

    @Transactional
    Placement place(String email, UUID key, OrderController.Checkout checkout) {
        // Serialize submissions for this customer so a concurrent retry sees the committed order.
        long customer = customer(email, true);
        String requestHash = fingerprint(checkout);
        var existing = database.query("""
                SELECT id, order_number, request_hash, placed_at, payment, subtotal_paise, tax_paise, total_paise,
                       coupon, discount_paise, delivery_paise, fulfillment, store_id, recipient_name, street, city, pin, razorpay_mode
                FROM customer_order WHERE customer_id = ? AND idempotency_key = ?
                """, OrderService::summary, customer, key.toString()).stream().findFirst();
        if (existing.isPresent()) {
            var order = existing.get();
            if (!order.requestHash.equals(requestHash)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This checkout attempt already belongs to a different order.");
            }
            return new Placement(receipt(order), true);
        }

        var destination = destinations.resolve(customer, checkout);
        var address = destination.address();
        var items = lines(checkout.items());
        var created = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
        var bill = price(customer, items, destination.mode(), checkout.coupon(), created.atZoneSameInstant(INDIA).toLocalDate(), true);
        if (bill.couponError() != null) throw rejected(bill.couponError());
        if (checkout.expectedTotalPaise() != null && checkout.expectedTotalPaise() != bill.totalPaise()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Prices changed. Review your cart and try again.");
        }
        limits.check("order", Long.toString(customer), 20);
        String orderNumber = UUID.randomUUID().toString();
        var paymentMode = checkout.payment() == OrderController.Payment.RAZORPAY ? gateway.mode() : null;
        String insertOrder = """
                INSERT INTO customer_order
                (order_number, customer_id, idempotency_key, request_hash, placed_at, payment,
                 recipient_name, phone, street, city, pin, subtotal_paise, tax_paise, total_paise, fulfillment, store_id,
                 coupon, discount_paise, delivery_paise, razorpay_mode)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """;
        Object[] values = { orderNumber, customer, key.toString(), requestHash, created, checkout.payment().name(),
                address.name(), address.phone(), address.street(), address.city(),
                address.pin(), bill.subtotalPaise(), bill.taxPaise(), bill.totalPaise(), destination.mode().name(),
                destination.storeId(), bill.coupon(), bill.discountPaise(), bill.deliveryPaise(),
                paymentMode == null ? null : paymentMode.name() };
        var generatedId = new GeneratedKeyHolder();
        database.update(connection -> {
            var statement = connection.prepareStatement(insertOrder, new String[] { "id" });
            new ArgumentPreparedStatementSetter(values).setValues(statement);
            return statement;
        }, generatedId);
        long id = Objects.requireNonNull(generatedId.getKey(), "The order insert did not return an ID").longValue();
        var rows = IntStream.range(0, items.size()).mapToObj(index -> {
            Line line = items.get(index);
            return new Object[] { id, index, line.name, line.description, line.quantity, line.unitPaise, line.productId };
        }).toList();
        database.batchUpdate("""
                INSERT INTO order_line (order_id, line_number, pizza_name, description, quantity, unit_paise, product_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, rows);
        if (checkout.payment() != OrderController.Payment.RAZORPAY) queueConfirmation(id);

        return new Placement(new Receipt(orderNumber, created, checkout.payment().name(), paymentMode, bill.subtotalPaise(),
                bill.taxPaise(), bill.totalPaise(), bill.coupon(), bill.discountPaise(), bill.deliveryPaise(), items, new FulfillmentDetails(destination.mode().name(), destination.storeId(),
                address.name(), address.street(), address.city(), address.pin())), false);
    }

    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");

    record Pricing(long subtotalPaise, long taxPaise, long totalPaise, String coupon,
                   long discountPaise, long deliveryPaise, Map<String, String> unavailable,
                   boolean birthdayMissing, String couponError) {}

    private List<Line> lines(List<OrderController.Item> requested) {
        return requested.stream().map(item -> {
            var pizza = catalog.price(item.id());
            return new Line(pizza.name(), pizza.description(), item.quantity(), pizza.unitPaise(), item.id());
        }).toList();
    }

    Pricing quote(String email, OrderController.Quote request) {
        return price(customer(email, false), lines(request.items()), request.fulfillment(),
                request.coupon(), LocalDate.now(INDIA), false);
    }

    void saveBirthday(String email, OrderController.Birthday birthday) {
        try {
            MonthDay.of(birthday.month(), birthday.day());
        } catch (java.time.DateTimeException invalid) {
            throw rejected("Choose a valid birthday.");
        }
        int md = birthday.month() * 100 + birthday.day();
        if (database.update("UPDATE customer_account SET birthday_md = ? WHERE email = ? AND (birthday_md IS NULL OR birthday_md = ?)",
                md, email, md) != 1) throw rejected("Your birthday is already set.");
    }

    private Pricing price(long customer, List<Line> items, OrderController.Fulfillment mode, String input, LocalDate today,
                          boolean reserveCoupons) {
        long subtotal = items.stream().mapToLong(line -> line.unitPaise * line.quantity).sum();
        String code = input == null ? "" : input.strip().toUpperCase(Locale.ROOT);
        var status = database.queryForObject("""
                SELECT a.birthday_md,
                    COUNT(CASE WHEN o.payment <> 'RAZORPAY' OR o.razorpay_payment_id IS NOT NULL THEN 1 END) AS orders_count,
                    COUNT(CASE WHEN o.payment = 'RAZORPAY' AND o.razorpay_payment_id IS NULL AND o.coupon = 'FIRST3'
                        THEN 1 END) AS reserved_first,
                    COUNT(CASE WHEN o.coupon = 'BIRTHDAY' AND o.placed_at >= ?
                        AND (o.payment <> 'RAZORPAY' OR o.razorpay_payment_id IS NOT NULL OR ?) THEN 1 END) AS redeemed
                FROM customer_account a LEFT JOIN customer_order o ON a.id = o.customer_id
                    AND (o.payment <> 'RAZORPAY' OR o.razorpay_mode = ?)
                WHERE a.id = ? GROUP BY a.id, a.birthday_md
                """, (row, index) -> new Eligibility(row.getObject("birthday_md", Integer.class),
                        row.getLong("orders_count"), row.getLong("reserved_first"), row.getLong("redeemed") > 0),
                today.withDayOfYear(1).atStartOfDay(INDIA).toOffsetDateTime(), reserveCoupons,
                gateway.mode() == RazorpayGateway.Mode.LIVE ? "LIVE" : "TEST", customer);
        var unavailable = new HashMap<String, String>();
        if (status.count() >= 3) unavailable.put("FIRST3", "You’ve already placed three orders.");
        else if (reserveCoupons && status.count() + status.reservedFirst() >= 3)
            unavailable.put("FIRST3", "This offer is reserved by a pending online checkout.");
        if (status.count() < 3) {
            unavailable.put("SAVE5", "Available after three orders.");
            unavailable.put("BIG10", "Available after three orders.");
        } else {
            if (subtotal <= 59900) unavailable.put("SAVE5", "Requires a subtotal above ₹599.");
            if (subtotal <= 200000) unavailable.put("BIG10", "Requires a subtotal above ₹2,000.");
        }
        int weekly = thursday(today, subtotal);
        if (weekly == 0) unavailable.put("THURSDAY", today.getDayOfWeek() != DayOfWeek.THURSDAY
                ? "Available on Thursdays in India." : "Requires a subtotal above ₹799.");
        if (status.birthDate() == null) unavailable.put("BIRTHDAY", "Set your birthday in My Account to check eligibility.");
        else if (status.redeemed()) unavailable.put("BIRTHDAY", "Already used this year.");
        else if (status.birthDate() != today.getMonthValue() * 100 + today.getDayOfMonth())
            unavailable.put("BIRTHDAY", "Available on your birthday in India.");

        boolean freeDeliveryCoupon = "FREEDEL".equals(code);
        int percent = switch (code) {
            case "", "FREEDEL" -> 0;
            case "GANESH50" -> 50;
            case "FIRST3", "BIG10" -> 10;
            case "SAVE5" -> 5;
            case "THURSDAY" -> weekly;
            case "BIRTHDAY" -> today.getMonthValue();
            default -> -1;
        };
        String error = percent < 0 ? "Unknown coupon." : unavailable.get(code);
        if (freeDeliveryCoupon && mode != OrderController.Fulfillment.DELIVERY) {
            error = "This coupon is only available for delivery orders.";
        }
        if (error != null) percent = 0;
        long discount = (subtotal * percent + 50) / 100;
        long tax = catalog.tax(subtotal - discount);
        long delivery = mode == OrderController.Fulfillment.DELIVERY && subtotal <= 39900 && !freeDeliveryCoupon ? 7900 : 0;
        String appliedCoupon = error == null && (freeDeliveryCoupon || percent > 0) ? code : null;
        return new Pricing(subtotal, tax, subtotal - discount + tax + delivery,
                appliedCoupon, discount, delivery, unavailable, status.birthDate() == null, error);
    }

    static int thursday(LocalDate today, long subtotal) {
        if (today.getDayOfWeek() != DayOfWeek.THURSDAY || subtotal <= 79900) return 0;
        return subtotal > 109900 ? 40 : 30;
    }

    private record Eligibility(Integer birthDate, long count, long reservedFirst, boolean redeemed) {}

    private static ResponseStatusException rejected(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    History history(String email, Long before) {
        long customer = customer(email, false);
        var page = database.query("""
                SELECT id, order_number, request_hash, placed_at, payment, subtotal_paise, tax_paise, total_paise,
                       coupon, discount_paise, delivery_paise, fulfillment, store_id, recipient_name, street, city, pin, razorpay_mode
                FROM customer_order WHERE customer_id = ? AND id < ?
                  AND (payment <> 'RAZORPAY' OR razorpay_payment_id IS NOT NULL)
                ORDER BY id DESC LIMIT ?
                """, OrderService::summary, customer, before == null ? Long.MAX_VALUE : before, PAGE_SIZE + 1);
        var orders = page.subList(0, Math.min(page.size(), PAGE_SIZE));
        var lines = historyLines(orders);
        var results = orders.stream().map(order -> receipt(order, lines.getOrDefault(order.id, List.of()))).toList();
        Long next = page.size() > PAGE_SIZE ? page.get(PAGE_SIZE - 1).id : null;
        return new History(results, next);
    }

    private long customer(String email, boolean lock) {
        return database.query("SELECT id FROM customer_account WHERE email = ?" + (lock ? " FOR UPDATE" : ""),
                (row, index) -> row.getLong(1), email).stream().findFirst().orElseThrow(
                () -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again."));
    }

    Reorder reorder(String email, String number) {
        var ids = database.query("""
                SELECT id FROM customer_order WHERE customer_id = ? AND order_number = ?
                AND (payment <> 'RAZORPAY' OR razorpay_payment_id IS NOT NULL)
                """,
                (row, index) -> row.getLong(1), customer(email, false), number);
        if (ids.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found.");
        var available = new java.util.ArrayList<Line>();
        var skipped = new java.util.ArrayList<String>();
        database.query("""
                SELECT product_id, pizza_name, description, quantity FROM order_line WHERE order_id = ? ORDER BY line_number
                """, row -> {
            String name = row.getString(2);
            String id = row.getString(1);
            if (id == null) id = catalog.legacyProductId(name, row.getString(3));
            if (id == null) {
                skipped.add(name);
                return;
            }
            try {
                var product = catalog.price(id);
                available.add(new Line(product.name(), product.description(), row.getInt(4), product.unitPaise(), id));
            } catch (ResponseStatusException unavailable) {
                skipped.add(name);
            }
        }, ids.get(0));
        return new Reorder(available, skipped);
    }

    record Reorder(List<Line> items, List<String> skipped) {}

    private Map<Long, List<Line>> historyLines(List<Summary> orders) {
        if (orders.isEmpty()) return Map.of();
        String placeholders = String.join(", ", Collections.nCopies(orders.size(), "?"));
        var lines = new HashMap<Long, List<Line>>();
        Object[] ids = orders.stream().map(Summary::id).toArray();
        database.query("""
                SELECT order_id, pizza_name, description, quantity, unit_paise, product_id FROM order_line
                WHERE order_id IN (%s) ORDER BY order_id, line_number
                """.formatted(placeholders), row -> {
            lines.computeIfAbsent(row.getLong("order_id"), ignored -> new ArrayList<>()).add(readLine(row));
        }, ids);
        return lines;
    }

    private Receipt receipt(Summary order) {
        var lines = database.query("""
                SELECT pizza_name, description, quantity, unit_paise, product_id FROM order_line
                WHERE order_id = ? ORDER BY line_number
                """, (row, index) -> readLine(row), order.id);
        return receipt(order, lines);
    }

    private static Line readLine(ResultSet row) throws SQLException {
        return new Line(row.getString("pizza_name"), row.getString("description"), row.getInt("quantity"),
                row.getLong("unit_paise"), row.getString("product_id"));
    }

    private Receipt receipt(Summary order, List<Line> lines) {
        return new Receipt(order.number, order.placedAt, order.payment, order.razorpayMode, order.subtotal, order.tax,
                order.total, order.coupon, order.discount, order.delivery, lines, order.destination);
    }

    Receipt receipt(long id) {
        var order = database.queryForObject("""
                SELECT id, order_number, request_hash, placed_at, payment, subtotal_paise, tax_paise, total_paise,
                       coupon, discount_paise, delivery_paise, fulfillment, store_id, recipient_name, street, city, pin, razorpay_mode
                FROM customer_order WHERE id = ?
                """, OrderService::summary, id);
        return receipt(order);
    }

    void queueConfirmation(long id) {
        database.update("INSERT INTO order_confirmation (order_id, next_attempt_at) VALUES (?, ?)",
                id, OffsetDateTime.now(ZoneOffset.UTC));
    }

    private static Summary summary(ResultSet row, int index) throws SQLException {
        String mode = row.getString("razorpay_mode");
        return new Summary(row.getLong("id"), row.getString("order_number"), row.getString("request_hash"),
                row.getObject("placed_at", OffsetDateTime.class), row.getString("payment"),
                mode == null ? null : RazorpayGateway.Mode.valueOf(mode),
                row.getLong("subtotal_paise"), row.getLong("tax_paise"), row.getLong("total_paise"),
                row.getString("coupon"), row.getLong("discount_paise"), row.getLong("delivery_paise"),
                new FulfillmentDetails(row.getString("fulfillment"), row.getString("store_id"),
                        row.getString("recipient_name"), row.getString("street"), row.getString("city"), row.getString("pin")));
    }

    String fingerprint(OrderController.Checkout checkout) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(mapper.writeValueAsBytes(checkout)));
        } catch (NoSuchAlgorithmException | JsonProcessingException exception) {
            throw new IllegalStateException("Could not fingerprint checkout", exception);
        }
    }

    record Line(String name, String description, int quantity, long unitPaise, String productId) {}
    record FulfillmentDetails(String mode, String storeId, String name, String street, String city, String pin) {}
    record Receipt(String orderNumber, OffsetDateTime placedAt, String payment, RazorpayGateway.Mode razorpayMode, long subtotalPaise,
                   long taxPaise, long totalPaise, String coupon, long discountPaise, long deliveryPaise, List<Line> items, FulfillmentDetails destination) {}
    record History(List<Receipt> orders, Long next) {}
    record Placement(Receipt receipt, boolean replayed) {}
    private record Summary(long id, String number, String requestHash, OffsetDateTime placedAt, String payment,
                           RazorpayGateway.Mode razorpayMode,
                           long subtotal, long tax, long total, String coupon, long discount, long delivery, FulfillmentDetails destination) {}
}
