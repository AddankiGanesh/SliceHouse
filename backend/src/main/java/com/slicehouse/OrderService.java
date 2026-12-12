package com.slicehouse;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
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

    OrderService(JdbcTemplate database, OrderCatalog catalog, ObjectMapper mapper, AuthRateLimits limits,
                 OrderDestination destinations) {
        this.database = database;
        this.catalog = catalog;
        this.mapper = mapper;
        this.limits = limits;
        this.destinations = destinations;
    }

    @Transactional
    Placement place(String email, UUID key, OrderController.Checkout checkout) {
        // Serialize submissions for this customer so a concurrent retry sees the committed order.
        long customer = customer(email, true);
        String requestHash = fingerprint(checkout);
        var existing = database.query("""
                SELECT id, order_number, request_hash, placed_at, payment, subtotal_paise, tax_paise, total_paise,
                       fulfillment, store_id, recipient_name, street, city, pin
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
        var items = checkout.items().stream().map(item -> {
            var pizza = catalog.price(item.id());
            return new Line(pizza.name(), pizza.description(), item.quantity(), pizza.unitPaise());
        }).toList();
        long subtotal = items.stream().mapToLong(line -> line.unitPaise * line.quantity).sum();
        long tax = catalog.tax(subtotal);
        limits.check("order", Long.toString(customer), 20);
        String orderNumber = UUID.randomUUID().toString();
        var created = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
        database.update("""
                INSERT INTO customer_order
                (order_number, customer_id, idempotency_key, request_hash, placed_at, payment,
                 recipient_name, phone, street, city, pin, subtotal_paise, tax_paise, total_paise, fulfillment, store_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, orderNumber, customer, key.toString(), requestHash, created, checkout.payment().name(),
                address.name(), address.phone(), address.street(), address.city(),
                address.pin(), subtotal, tax, subtotal + tax, destination.mode().name(), destination.storeId());
        Long id = database.queryForObject("SELECT id FROM customer_order WHERE order_number = ?", Long.class, orderNumber);
        var rows = IntStream.range(0, items.size()).mapToObj(index -> {
            Line line = items.get(index);
            return new Object[] { id, index, line.name, line.description, line.quantity, line.unitPaise };
        }).toList();
        database.batchUpdate("""
                INSERT INTO order_line (order_id, line_number, pizza_name, description, quantity, unit_paise)
                VALUES (?, ?, ?, ?, ?, ?)
                """, rows);
        database.update("INSERT INTO order_confirmation (order_id, next_attempt_at) VALUES (?, ?)", id, created);

        return new Placement(new Receipt(orderNumber, created, checkout.payment().name(), subtotal, tax,
                subtotal + tax, items, new FulfillmentDetails(destination.mode().name(), destination.storeId(),
                address.name(), address.street(), address.city(), address.pin())), false);
    }

    History history(String email, Long before) {
        long customer = customer(email, false);
        var page = database.query("""
                SELECT id, order_number, request_hash, placed_at, payment, subtotal_paise, tax_paise, total_paise,
                       fulfillment, store_id, recipient_name, street, city, pin
                FROM customer_order WHERE customer_id = ? AND id < ?
                ORDER BY id DESC LIMIT ?
                """, OrderService::summary, customer, before == null ? Long.MAX_VALUE : before, PAGE_SIZE + 1);
        var results = page.stream().limit(PAGE_SIZE).map(this::receipt).toList();
        Long next = page.size() > PAGE_SIZE ? page.get(PAGE_SIZE - 1).id : null;
        return new History(results, next);
    }

    private long customer(String email, boolean lock) {
        return database.query("SELECT id FROM customer_account WHERE email = ?" + (lock ? " FOR UPDATE" : ""),
                (row, index) -> row.getLong(1), email).stream().findFirst().orElseThrow(
                () -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please sign in again."));
    }

    private Receipt receipt(Summary order) {
        var lines = database.query("""
                SELECT pizza_name, description, quantity, unit_paise FROM order_line
                WHERE order_id = ? ORDER BY line_number
                """, (row, index) -> new Line(row.getString(1), row.getString(2), row.getInt(3), row.getLong(4)), order.id);
        return new Receipt(order.number, order.placedAt, order.payment, order.subtotal, order.tax, order.total, lines, order.destination);
    }

    private static Summary summary(ResultSet row, int index) throws SQLException {
        return new Summary(row.getLong("id"), row.getString("order_number"), row.getString("request_hash"),
                row.getObject("placed_at", OffsetDateTime.class), row.getString("payment"),
                row.getLong("subtotal_paise"), row.getLong("tax_paise"), row.getLong("total_paise"),
                new FulfillmentDetails(row.getString("fulfillment"), row.getString("store_id"),
                        row.getString("recipient_name"), row.getString("street"), row.getString("city"), row.getString("pin")));
    }

    private String fingerprint(OrderController.Checkout checkout) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(mapper.writeValueAsBytes(checkout)));
        } catch (NoSuchAlgorithmException | JsonProcessingException exception) {
            throw new IllegalStateException("Could not fingerprint checkout", exception);
        }
    }

    record Line(String name, String description, int quantity, long unitPaise) {}
    record FulfillmentDetails(String mode, String storeId, String name, String street, String city, String pin) {}
    record Receipt(String orderNumber, OffsetDateTime placedAt, String payment, long subtotalPaise,
                   long taxPaise, long totalPaise, List<Line> items, FulfillmentDetails destination) {}
    record History(List<Receipt> orders, Long next) {}
    record Placement(Receipt receipt, boolean replayed) {}
    private record Summary(long id, String number, String requestHash, OffsetDateTime placedAt, String payment,
                           long subtotal, long tax, long total, FulfillmentDetails destination) {}
}
