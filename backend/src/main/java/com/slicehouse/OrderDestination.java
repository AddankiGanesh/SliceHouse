package com.slicehouse;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class OrderDestination {
    private final Map<String, Store> stores;
    private final AddressBook addressBook;
    private final CheckoutAddress addresses;

    OrderDestination(ObjectMapper mapper, AddressBook addressBook, CheckoutAddress addresses) throws IOException {
        this.addressBook = addressBook;
        this.addresses = addresses;
        try (var input = new ClassPathResource("fulfillment-stores.json").getInputStream()) {
            stores = mapper.readValue(input, new TypeReference<Map<String, Store>>() {});
        }
    }

    Destination resolve(long customer, OrderController.Checkout checkout) {
        if (checkout.fulfillment() == OrderController.Fulfillment.DINE_IN) {
            Store store = checkout.storeId() == null ? null : stores.get(checkout.storeId());
            if (store == null || checkout.address() != null || checkout.savedAddressId() != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a dine-in restaurant.");
            }
            if (checkout.payment() == OrderController.Payment.DELIVERY) throw invalidPayment();
            return new Destination(OrderController.Fulfillment.DINE_IN, checkout.storeId(),
                    new OrderController.Address(store.name(), "", store.street(), store.city(), store.pin()));
        }
        if (checkout.storeId() != null || (checkout.address() == null) == (checkout.savedAddressId() == null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose one delivery address.");
        }
        if (checkout.payment() == OrderController.Payment.AT_STORE) throw invalidPayment();
        var address = checkout.savedAddressId() == null ? addresses.require(checkout.address())
                : addressBook.find(customer, checkout.savedAddressId());
        return new Destination(OrderController.Fulfillment.DELIVERY, null, address);
    }

    private static ResponseStatusException invalidPayment() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a payment method for this order.");
    }

    record Destination(OrderController.Fulfillment mode, String storeId, OrderController.Address address) {}
    private record Store(String name, String street, String city, String pin) {}
}
