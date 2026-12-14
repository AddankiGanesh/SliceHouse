package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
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
        if (parts[0].equals("pizza")) return configuredPizza(parts);
        if (parts[0].equals("pack")) return configuredPack(parts);
        if (parts.length != 4 || !parts[0].equals("custom")) throw invalidPizza();
        Size size = catalog.sizes.get(parts[1]);
        Entry crust = catalog.crusts.get(parts[2]);
        if (size == null || crust == null) throw invalidPizza();

        var toppings = addedToppings(parts[3]);
        String description = size.name + " (" + parts[1] + " inch), " + crust.name
                + ", tomato sauce" + (toppings.names.isEmpty() ? "" : ", " + String.join(", ", toppings.names));
        return new PricedPizza("Build Your Own Pizza", description, (crust.price + size.extra + toppings.price) * 100);
    }

    private PricedPizza configuredPizza(String[] parts) {
        if (parts.length != 5) throw invalidPizza();
        var type = pizzaType(parts[1]);
        var size = catalog.sizes.get(parts[2]);
        var crust = catalog.crusts.get(parts[3]);
        if (type == null || size == null || crust == null || ((type == PizzaType.MINI) != "8".equals(parts[2]))) {
            throw invalidPizza();
        }
        var product = price(parts[1]);
        var toppings = addedToppings(parts[4]);
        int extra = (type == PizzaType.MINI ? 0 : size.extra) + crust.price - catalog.crusts.get("crust-hand").price + toppings.price;
        String description = size.name + " (" + parts[2] + " inch), " + crust.name
                + (toppings.names.isEmpty() ? "" : ", extra toppings: " + String.join(", ", toppings.names));
        return new PricedPizza(product.name, description, product.unitPaise + extra * 100);
    }

    private PricedPizza configuredPack(String[] parts) {
        if (parts.length != 3) throw invalidPack();
        var pack = catalog.partyPacks.get(parts[1]);
        String mealId = pack == null ? parts[1] : pack.meal;
        var meal = mealId == null ? null : catalog.extras.get(mealId);
        var components = pack != null && pack.includes != null ? pack.includes : meal == null ? null : meal.includes;
        if (components == null) throw invalidPack();
        var pizzas = components.stream().filter(id -> pizzaType(id) != null).toList();
        if (pizzas.size() != 1) throw invalidPack();
        String defaultId = pizzas.get(0);
        var defaultPizza = price(defaultId);
        int quantity = pack == null ? 1 : pack.quantity;
        long total = quantity * (meal != null ? meal.price * 100L : components.stream().mapToLong(id -> price(id).unitPaise).sum());
        var description = new ArrayList<String>();
        var used = new java.util.HashSet<String>();
        int selected = 0;
        for (String choice : parts[2].split(",", -1)) {
            String[] pair = choice.split("=", -1);
            if (pair.length != 2 || !pair[1].matches("[1-9][0-9]?") || !used.add(pair[0])
                    || pizzaType(pair[0]) != pizzaType(defaultId)) throw invalidPack();
            int count = Integer.parseInt(pair[1]);
            selected += count;
            if (selected > quantity) throw invalidPack();
            var replacement = price(pair[0]);
            total += count * Math.max(0, replacement.unitPaise - defaultPizza.unitPaise);
            description.add(count + " × " + replacement.name);
        }
        if (selected != quantity) throw invalidPack();
        for (String side : components) {
            if (!side.equals(defaultId)) description.add(quantity + " × " + price(side).name);
        }
        return new PricedPizza(pack == null ? meal.name : pack.name, String.join(", ", description), total);
    }

    private PizzaType pizzaType(String id) {
        if (catalog.menu.containsKey(id)) return PizzaType.REGULAR;
        var product = catalog.extras.get(id);
        if (product == null) return null;
        return switch (product.category) {
            case "veg", "meat" -> PizzaType.REGULAR;
            case "mini" -> PizzaType.MINI;
            default -> null;
        };
    }

    private Toppings addedToppings(String input) {
        int price = 0;
        var names = new ArrayList<String>();
        var portions = new HashMap<String, Integer>();
        if (!input.isEmpty()) {
            for (String toppingId : input.split(",", -1)) {
                Entry topping = catalog.toppings.get(toppingId);
                if (topping == null || portions.merge(toppingId, 1, Integer::sum) > 3) throw invalidPizza();
                names.add(topping.name);
                price += topping.price;
            }
        }
        return new Toppings(names, price);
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

    private static ResponseStatusException invalidPack() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "A pack in your cart has invalid pizza choices. Remove it and configure it again.");
    }

    record PricedPizza(String name, String description, long unitPaise) {}
    private record Entry(String name, int price) {}
    private record Extra(String name, String description, int price, String category, List<String> includes) {}
    private record Size(String name, int extra) {}
    private record Pack(String name, int quantity, String meal, List<String> includes) {}
    private record Toppings(List<String> names, int price) {}
    private enum PizzaType { REGULAR, MINI }
    private record Catalog(Map<String, Entry> menu, Map<String, Extra> extras, Map<String, Entry> toppings, Map<String, Entry> crusts,
                           Map<String, Size> sizes, Map<String, Pack> partyPacks, int taxPercent) {}
}
