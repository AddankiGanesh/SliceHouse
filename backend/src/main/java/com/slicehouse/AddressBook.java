package com.slicehouse;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/addresses")
class AddressBook {
    private final JdbcTemplate database;
    private final CheckoutAddress validator;
    private final CustomerBirthdays birthdays;

    AddressBook(JdbcTemplate database, CheckoutAddress validator, CustomerBirthdays birthdays) {
        this.database = database;
        this.validator = validator;
        this.birthdays = birthdays;
    }

    @GetMapping
    List<SavedAddress> list(Authentication user) {
        return database.query("""
                SELECT a.id, a.label, a.recipient_name, a.phone, a.street, a.city, a.pin
                FROM customer_address a JOIN customer_account c ON c.id = a.customer_id
                WHERE c.email = ? ORDER BY a.created_at, a.id
                """, AddressBook::read, user.getName());
    }

    @PostMapping
    @Transactional
    public ResponseEntity<SavedAddress> save(Authentication user, @Valid @RequestBody NewAddress request) {
        OrderController.Address address = validator.require(request.address());
        String label = request.label().strip();
        long customer = database.query("SELECT id FROM customer_account WHERE email = ? FOR UPDATE",
                (row, index) -> row.getLong(1), user.getName()).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        List<SavedAddress> existing = list(user);
        birthdays.save(user.getName(), request.birthDate());
        var duplicate = existing.stream().filter(saved -> saved.label().equalsIgnoreCase(label) && saved.address().equals(address))
                .findFirst();
        if (duplicate.isPresent()) return ResponseEntity.ok(duplicate.get());
        if (existing.size() >= 20) throw new ResponseStatusException(HttpStatus.CONFLICT, "You can save up to 20 addresses.");
        UUID id = UUID.randomUUID();
        database.update("""
                INSERT INTO customer_address (id, customer_id, label, recipient_name, phone, street, city, pin)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, id.toString(), customer, label, address.name(), address.phone(), address.street(), address.city(), address.pin());
        return ResponseEntity.status(HttpStatus.CREATED).body(new SavedAddress(id, label, address));
    }

    OrderController.Address find(long customer, UUID addressId) {
        return database.query("""
                SELECT id, label, recipient_name, phone, street, city, pin FROM customer_address
                WHERE customer_id = ? AND id = ?
                """, AddressBook::read, customer, addressId.toString()).stream().findFirst().map(SavedAddress::address)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an available saved address."));
    }

    @ExceptionHandler(CheckoutAddress.InvalidAddress.class)
    ResponseEntity<?> invalidAddress(CheckoutAddress.InvalidAddress error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage(), "fields", error.fields));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> invalidRequest(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message",
                error.getReason() == null ? "Could not save this address." : error.getReason()));
    }

    private static SavedAddress read(ResultSet row, int index) throws SQLException {
        return new SavedAddress(UUID.fromString(row.getString("id")), row.getString("label"),
                new OrderController.Address(row.getString("recipient_name"), row.getString("phone"),
                        row.getString("street"), row.getString("city"), row.getString("pin")));
    }

    record SavedAddress(UUID id, String label, OrderController.Address address) {}
    record NewAddress(@NotBlank @Size(max = 40) String label, @NotNull OrderController.Address address, LocalDate birthDate) {}
}
