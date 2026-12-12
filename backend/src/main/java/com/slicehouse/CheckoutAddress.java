package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

@Component
class CheckoutAddress {
    private final Map<String, Constraint> fields = new LinkedHashMap<>();
    private final Pattern phoneInput;

    CheckoutAddress(ObjectMapper mapper) throws IOException {
        try (var stream = new ClassPathResource("checkout-address.json").getInputStream()) {
            Rules rules = mapper.readValue(stream, Rules.class);
            phoneInput = Pattern.compile(rules.phoneInput);
            rules.fields.forEach((key, field) -> fields.put(key, new Constraint(field, Pattern.compile(field.format))));
        }
    }

    Result validate(OrderController.Address address) {
        var errors = new LinkedHashMap<String, String>();
        String name = validate("name", address.name(), errors);
        String phone = validate("phone", address.phone(), errors);
        String street = validate("street", address.street(), errors);
        String city = validate("city", address.city(), errors);
        String pin = validate("pin", address.pin(), errors);
        return new Result(new OrderController.Address(name, phone, street, city, pin), errors);
    }

    OrderController.Address require(OrderController.Address address) {
        Result result = validate(address);
        if (!result.errors().isEmpty()) throw new InvalidAddress(result.errors());
        return result.address();
    }

    private String validate(String key, String input, Map<String, String> errors) {
        Constraint rule = fields.get(key);
        String value = input == null ? "" : input.strip();
        if (value.isEmpty()) {
            errors.put(key, rule.field.required);
        } else if (value.length() > rule.field.maxLength) {
            errors.put(key, rule.field.label + " must be " + rule.field.maxLength + " characters or fewer.");
        } else if (key.equals("phone")) {
            String national = nationalPhoneNumber(value);
            if (national == null || !rule.pattern.matcher(national).matches()) {
                errors.put(key, rule.field.invalid);
            } else {
                value = "+91" + national;
            }
        } else if (!rule.pattern.matcher(value).matches()) {
            errors.put(key, rule.field.invalid);
        }
        return value;
    }

    private String nationalPhoneNumber(String value) {
        if (!phoneInput.matcher(value).matches()) return null;
        String compact = value.replaceAll("[() .-]", "");
        if (compact.startsWith("+")) return compact.startsWith("+91") ? compact.substring(3) : null;
        if (compact.startsWith("0091")) return compact.substring(4);
        if (compact.length() == 12 && compact.startsWith("91")) return compact.substring(2);
        if (compact.length() == 11 && compact.startsWith("0")) return compact.substring(1);
        return compact;
    }

    record Result(OrderController.Address address, Map<String, String> errors) {}
    static final class InvalidAddress extends RuntimeException {
        final Map<String, String> fields;

        InvalidAddress(Map<String, String> fields) {
            super("Check the highlighted delivery details.");
            this.fields = Map.copyOf(fields);
        }
    }
    private record Rules(String phoneInput, Map<String, Field> fields) {}
    private record Field(String label, int maxLength, String format, String required, String invalid) {}
    private record Constraint(Field field, Pattern pattern) {}
}
