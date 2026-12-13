package com.slicehouse;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.servlet.http.HttpServletRequest;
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
    private final CheckoutDevice devices;

    OrderController(OrderService orders, CheckoutDevice devices) {
        this.orders = orders;
        this.devices = devices;
    }

    @PostMapping("/challenge")
    DeviceChallenge challenge(Authentication user, @RequestHeader("Idempotency-Key") UUID key,
                              @Valid @RequestBody Checkout checkout, HttpServletRequest request) {
        return new DeviceChallenge(devices.issue(request, user.getName(), key, orders.fingerprint(checkout)));
    }

    @PostMapping
    ResponseEntity<?> place(Authentication user, @RequestHeader("Idempotency-Key") UUID key,
                            @RequestHeader(value = "X-Checkout-Challenge", required = false) UUID challenge,
                            @RequestHeader(value = "X-Checkout-Proof", required = false) String proof,
                            @Valid @RequestBody Checkout checkout, HttpServletRequest request) {
        devices.verify(request, key, orders.fingerprint(checkout), challenge, proof);
        var order = orders.place(user.getName(), key, checkout);
        return ResponseEntity.status(order.replayed() ? HttpStatus.OK : HttpStatus.CREATED).body(order.receipt());
    }

    record DeviceChallenge(UUID challenge) {}

    @GetMapping("/{number}/reorder")
    OrderService.Reorder reorder(Authentication user, @org.springframework.web.bind.annotation.PathVariable("number") UUID number) {
        return orders.reorder(user.getName(), number.toString());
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

    @ExceptionHandler(CheckoutAddress.InvalidAddress.class)
    ResponseEntity<?> invalidAddress(CheckoutAddress.InvalidAddress error) {
        return ResponseEntity.badRequest().body(Map.of("message", error.getMessage(), "fields", error.fields));
    }

    record Checkout(@NotNull @Size(min = 1, max = 50) List<@NotNull @Valid Item> items,
                    @Valid Address address, @NotNull Payment payment,
                    @JsonInclude(JsonInclude.Include.NON_NULL) Fulfillment fulfillment,
                    @JsonInclude(JsonInclude.Include.NON_NULL) @Size(max = 40) String storeId,
                    @JsonInclude(JsonInclude.Include.NON_NULL) UUID savedAddressId,
                    @JsonInclude(JsonInclude.Include.NON_NULL) @Size(max = 24) String coupon,
                    @JsonInclude(JsonInclude.Include.NON_NULL) Long expectedTotalPaise) {}

    record Quote(@NotNull @Size(min = 1, max = 50) List<@NotNull @Valid Item> items,
                 @NotNull Fulfillment fulfillment, @Size(max = 24) String coupon) {}

    @PostMapping("/quote")
    OrderService.Pricing quote(Authentication user, @Valid @RequestBody Quote request) {
        return orders.quote(user.getName(), request);
    }

    record Birthday(@Min(1) @Max(12) int month, @Min(1) @Max(31) int day) {}

    @PostMapping("/birthday")
    ResponseEntity<Void> birthday(Authentication user, @Valid @RequestBody Birthday birthday) {
        orders.saveBirthday(user.getName(), birthday);
        return ResponseEntity.noContent().build();
    }

    record Item(@NotBlank @Size(max = 600) String id, @Min(1) @Max(99) int quantity) {}

    record Address(String name, String phone, String street, String city, String pin) {}

    enum Payment { DELIVERY, AT_STORE, DEMO }
    enum Fulfillment { DELIVERY, DINE_IN }
}
