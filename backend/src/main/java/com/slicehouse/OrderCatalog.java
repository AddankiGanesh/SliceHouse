package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class OrderCatalog {
    private final Catalog catalog;

    OrderCatalog(ObjectMapper mapper) throws IOException {
        try (var input = new ClassPathResource("order-catalog.json").getInputStream()) {
            catalog = mapper.readValue(input, Catalog.class);
        }
    }

    PricedPizza price(String id) {
        Entry menuPizza = catalog.menu.get(id);
        if (menuPizza != null) {
            return new PricedPizza(menuPizza.name, "10-inch crust", menuPizza.price * 100);
        }
        Extra extra = catalog.extras.get(id);
        if (extra != null) {
            return new PricedPizza(extra.name, extra.description, extra.price * 100);
        }

        String[] parts = id.split(":", -1);
        if (parts.length != 4 || !parts[0].equals("custom")) throw invalidPizza();
        Size size = catalog.sizes.get(parts[1]);
        Entry crust = catalog.crusts.get(parts[2]);
        if (size == null || crust == null) throw invalidPizza();

        int price = crust.price + size.extra;
        var names = new ArrayList<String>();
        var portions = new HashMap<String, Integer>();
        if (!parts[3].isEmpty()) {
            for (String toppingId : parts[3].split(",", -1)) {
                Entry topping = catalog.toppings.get(toppingId);
                if (topping == null || portions.merge(toppingId, 1, Integer::sum) > 3) throw invalidPizza();
                names.add(topping.name);
                price += topping.price;
            }
        }
        String description = size.name + " (" + parts[1] + " inch), " + crust.name
                + ", tomato sauce" + (names.isEmpty() ? "" : ", " + String.join(", ", names));
        return new PricedPizza("Build Your Own Pizza", description, price * 100);
    }

    String legacyProductId(String name, String description) {
        if (name.equals("Build Your Own Pizza")) return legacyCustomId(description);
        var matches = java.util.stream.Stream.concat(catalog.menu.keySet().stream(), catalog.extras.keySet().stream())
                .filter(id -> {
                    var product = price(id);
                    return product.name().equals(name) && product.description().equals(description);
                }).limit(2).toList();
        return matches.size() == 1 ? matches.get(0) : null;
    }

    private String legacyCustomId(String description) {
        for (var size : catalog.sizes.entrySet()) {
            for (var crust : catalog.crusts.entrySet()) {
                String baseId = "custom:" + size.getKey() + ":" + crust.getKey() + ":";
                String baseDescription = price(baseId).description();
                if (description.equals(baseDescription)) return baseId;
                if (!description.startsWith(baseDescription + ", ")) continue;
                var ids = new ArrayList<String>();
                for (String name : description.substring(baseDescription.length() + 2).split(", ")) {
                    var matches = catalog.toppings.entrySet().stream().filter(entry -> entry.getValue().name().equals(name))
                            .map(Map.Entry::getKey).limit(2).toList();
                    if (matches.size() != 1) return null;
                    ids.add(matches.get(0));
                }
                return baseId + String.join(",", ids);
            }
        }
        return null;
    }

    long tax(long subtotalPaise) {
        return (subtotalPaise * catalog.taxPercent + 50) / 100;
    }

    private static ResponseStatusException invalidPizza() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "A pizza in your cart has options we no longer offer. Remove it and add it again.");
    }

    record PricedPizza(String name, String description, long unitPaise) {}
    private record Entry(String name, int price) {}
    private record Extra(String name, String description, int price) {}
    private record Size(String name, int extra) {}
    private record Catalog(Map<String, Entry> menu, Map<String, Extra> extras, Map<String, Entry> toppings, Map<String, Entry> crusts,
                           Map<String, Size> sizes, int taxPercent) {}
}
