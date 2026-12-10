package com.slicehouse;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/orders")
class OrderController {
    private final OrderService orders;
    private final CheckoutAddress addresses;

    OrderController(OrderService orders, CheckoutAddress addresses) {
        this.orders = orders;
        this.addresses = addresses;
    }

    @PostMapping
    ResponseEntity<?> place(Authentication user, @RequestHeader("Idempotency-Key") UUID key,
                            @RequestHeader(value = "X-Authenticator-Code", required = false) String code,
                            @Valid @RequestBody Checkout checkout) {
        var address = addresses.validate(checkout.address());
        if (!address.errors().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "message", "Check the highlighted delivery details.",
                    "fields", address.errors()));
        }
        var order = orders.place(user.getName(), key, checkout, address.address(), code);
        return ResponseEntity.status(order.replayed() ? HttpStatus.OK : HttpStatus.CREATED).body(order.receipt());
    }

    @GetMapping
    OrderService.History history(Authentication user, @RequestParam(required = false) Long before) {
        if (before != null && before <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid history cursor.");
        return orders.history(user.getName(), before);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<Map<String, String>> invalidOrder() {
        return ResponseEntity.badRequest().body(Map.of("message", "Check your delivery details and cart quantities."));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> orderError(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).body(Map.of("message", exception.getReason()));
    }

    record Checkout(@NotNull @Size(min = 1, max = 50) List<@NotNull @Valid Item> items,
                    @NotNull @Valid Address address, @NotNull Payment payment) {}

    record Item(@NotBlank @Size(max = 600) String id, @Min(1) @Max(99) int quantity) {}

    record Address(String name, String phone, String street, String city, String pin) {}

    enum Payment { DELIVERY, DEMO }
}
