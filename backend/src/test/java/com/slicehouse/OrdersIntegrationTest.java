package com.slicehouse;

import java.time.OffsetDateTime;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:orders_test;DB_CLOSE_DELAY=-1",
        "slicehouse.mail.from=orders@example.test",
        "slicehouse.orders.mail-poll-ms=3600000"
})
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class OrdersIntegrationTest {
    private static final String ALICE = "alice@example.test";
    private static final String BOB = "bob@example.test";
    private static final String ADDRESS = """
            "address":{"name":"Test Customer","phone":"9000000000","street":"10 Example Lane",
              "city":"Hyderabad","pin":"500001"},"payment":"DELIVERY"
            """;
    private static final String CHECKOUT = """
            {"customerId":"an-untrusted-customer-id",
             "items":[{"id":"margherita","quantity":1,"unitPaise":100},
                      {"id":"custom:12:crust-cheese:corn,corn","quantity":2}],%s}
            """.formatted(ADDRESS);

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired OrderConfirmationMail confirmations;
    @MockitoBean JavaMailSender mail;
    @MockitoBean CheckoutDevice devices;

    @BeforeEach
    void prepareDatabase() {
        database.update("DELETE FROM order_confirmation");
        database.update("DELETE FROM order_line");
        database.update("DELETE FROM customer_order");
        database.update("DELETE FROM customer_account");
        for (String account : new String[] { ALICE, BOB }) {
            database.update("INSERT INTO customer_account(email, display_name, password_hash) VALUES (?, ?, ?)",
                    account, "Test Customer", "unused");
        }
    }

    @Test
    void correlatesBrowserAndApiEventsWithoutLoggingInput(CapturedOutput output) throws Exception {
        String trace = UUID.randomUUID().toString();
        var response = mvc.perform(get("/api/orders?privateParameter=private-query-sample")
                        .with(user(ALICE).roles("CUSTOMER")).header(RequestLog.TRACE_HEADER, trace))
                .andExpect(status().isOk()).andExpect(header().exists(RequestLog.REQUEST_HEADER)).andReturn().getResponse();
        String requestId = response.getHeader(RequestLog.REQUEST_HEADER);
        assertTrue(RequestLog.validId(requestId));
        String payload = """
                {"traceId":"%s","events":[
                  {"action":"CART_ADD","page":"MENU","source":"STOREFRONT","formValue":"private-form-sample"},
                  {"action":"API_FAILED","page":"MENU","source":"ORDER_API","requestId":"%s","status":503}
                ]}
                """.formatted(trace, requestId);
        mvc.perform(post(BrowserEvents.PATH).header("Sec-Fetch-Site", "same-origin")
                        .contentType("application/json").content(payload))
                .andExpect(status().isNoContent());
        mvc.perform(post(BrowserEvents.PATH).header("Sec-Fetch-Site", "cross-site")
                        .contentType("application/json").content(payload))
                .andExpect(status().isForbidden());
        mvc.perform(post(BrowserEvents.PATH).header("Sec-Fetch-Site", "same-origin")
                        .contentType("application/json").content(payload.replace("CART_ADD", "unexpected-private-text")))
                .andExpect(status().isBadRequest());
        mvc.perform(post(BrowserEvents.PATH).header("Sec-Fetch-Site", "same-origin")
                        .contentType("application/json").content(" ".repeat(8193)))
                .andExpect(status().isPayloadTooLarge());
        String logs = output.getAll();
        assertTrue(logs.lines().anyMatch(line -> line.contains("api_request") && line.contains("OrderController.java")
                && line.contains(trace) && line.contains(requestId)));
        assertTrue(logs.lines().anyMatch(line -> line.contains("browser_action") && line.contains("CART_ADD") && line.contains(trace)));
        assertTrue(logs.lines().anyMatch(line -> line.contains("browser_action") && line.contains("API_FAILED")
                && line.contains("ERROR") && line.contains(requestId)));
        assertTrue(!logs.contains("private-query-sample") && !logs.contains("private-form-sample")
                && !logs.contains("unexpected-private-text"));
    }

    @Test
    void requiresRegistrationPhoneAndStoresItWithTheVerifiedAccount() throws Exception {
        var session = new MockHttpSession();
        String registration = """
                {"name":"New Customer","email":"new@example.test","password":"registration-test-password"%s}
                """;
        for (String phone : new String[] { "", ",\"phone\":\"123456789\"" }) {
            mvc.perform(post("/api/auth/register").session(session).with(csrf())
                            .contentType("application/json").content(registration.formatted(phone)))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(post("/api/auth/register").session(session).with(csrf())
                        .contentType("application/json").content(registration.formatted(",\"phone\":\"+91 98765-43210\"")))
                .andExpect(status().isAccepted());

        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(message.capture());
        var code = Pattern.compile("verification code is ([0-9]{6})").matcher(message.getValue().getText());
        assertTrue(code.find());
        mvc.perform(post("/api/auth/verify").session(session).with(csrf()).contentType("application/json")
                        .content("{\"code\":\"" + code.group(1) + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.phone").value("+919876543210"));
    }

    @Test
    void savesAnOptionalBirthdayWithTheFirstAddressAndKeepsItLocked() throws Exception {
        String entry = """
                {"label":"Home","birthDate":"2000-02-29","address":{"name":"Test Customer","phone":"9000000000",
                 "street":"10 Example Lane","city":"Hyderabad","pin":"500001"}}
                """;
        mvc.perform(post("/api/addresses").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(entry.replace("2000", "2996")))
                .andExpect(status().isBadRequest());
        assertEquals(0, database.queryForObject("SELECT COUNT(*) FROM customer_address", Integer.class));
        mvc.perform(post("/api/addresses").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(entry))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/addresses").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(entry.replace("2000", "2004").replace("Home", "Work")))
                .andExpect(status().isBadRequest());
        assertEquals(1, database.queryForObject("SELECT COUNT(*) FROM customer_address", Integer.class));
        mvc.perform(get("/api/auth/me").with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.birthDate").value("2000-02-29"));
    }

    @Test
    void profileValidatesMobileAndAcceptsCommonFormatting() throws Exception {
        String payload = """
                {"name":"Alice","email":"%s","phone":"%s"}
                """;
        mvc.perform(post("/api/auth/profile").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(payload.formatted(ALICE, "987654321")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Enter a mobile number with 10 to 15 digits, or leave it blank."));
        mvc.perform(post("/api/auth/profile").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(payload.formatted(ALICE, "+91 98765-43210")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.phone").value("+919876543210"));
    }

    @Test
    void profileStoresFullBirthdayOnceAndPreservesCouponMonthDay() throws Exception {
        String profile = """
                {"name":"Alice","email":"%s","phone":"","birthDate":"2000-02-29"}
                """.formatted(ALICE);
        mvc.perform(post("/api/auth/profile").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(profile))
                .andExpect(status().isOk()).andExpect(jsonPath("$.birthDate").value("2000-02-29"))
                .andExpect(jsonPath("$.birthdayMd").value(229));
        mvc.perform(post("/api/auth/profile").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(profile.replace("2000", "2004")))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/auth/profile").with(user(BOB).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(profile.replace(ALICE, BOB).replace("2000", "9996")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void quoteAndReceiptUseCanonicalDiscountAndFee() throws Exception {
        var payload = """
                {"items":[{"id":"pizza-fries-meal","quantity":1}],"coupon":"ganesh50","fulfillment":"DELIVERY",
                 "discountPaise":999999,%s}
                """.formatted(ADDRESS);
        mvc.perform(post("/api/orders/quote").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(payload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.deliveryPaise").value(7900))
                .andExpect(jsonPath("$.discountPaise").value(19950)).andExpect(jsonPath("$.totalPaise").value(28848));
        var key = UUID.randomUUID().toString();
        for (int i = 0; i < 2; i++) {
            mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                    .header("Idempotency-Key", key).contentType("application/json").content(payload))
                    .andExpect(status().is2xxSuccessful()).andExpect(jsonPath("$.coupon").value("GANESH50"))
                    .andExpect(jsonPath("$.totalPaise").value(28848));
        }
        mvc.perform(post("/api/orders/quote").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(payload.replace("DELIVERY", "DINE_IN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.deliveryPaise").value(0));
    }

    @Test
    void pricesAndStoresConfiguredPizzasAndMixedPacks() throws Exception {
        var payload = """
                {"items":[{"id":"pizza:margherita:12:crust-cheese:corn","quantity":1,"unitPaise":1},
                          {"id":"pack:birthday-8:mini-corn=3,mini-makhani=5","quantity":1}],
                 "fulfillment":"DELIVERY","expectedTotalPaise":346500,%s}
                """.formatted(ADDRESS);
        mvc.perform(post("/api/orders/quote").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(payload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.subtotalPaise").value(330000))
                .andExpect(jsonPath("$.totalPaise").value(346500));
        var response = mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType("application/json").content(payload))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.items[0].unitPaise").value(50400))
                .andExpect(jsonPath("$.items[1].unitPaise").value(279600))
                .andExpect(jsonPath("$.items[0].description").value(org.hamcrest.Matchers.containsString("Cheese burst")))
                .andExpect(jsonPath("$.items[1].description").value(org.hamcrest.Matchers.containsString("5 × Makhani Paneer Mini Pizza")))
                .andReturn().getResponse();
        String order = new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.getContentAsString()).path("orderNumber").asText();
        mvc.perform(get("/api/orders/{number}/reorder", order).with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[1].productId").value("pack:birthday-8:mini-corn=3,mini-makhani=5"));
    }

    @Test
    void rejectsInvalidSizesToppingsAndPackCounts() throws Exception {
        for (String id : new String[]{ "pizza:mini-corn:12:crust-hand:", "pizza:margherita:8:crust-hand:",
                "pizza:margherita:10:crust-cheese:corn,corn,corn,corn", "pack:birthday-8:mini-corn=7",
                "pack:birthday-8:mini-corn=9", "pack:birthday-8:mini-corn=4,mini-corn=4",
                "pack:birthday-8:mini-corn=3,margherita=5", "pack:birthday-8:mini-corn=3,coca-cola=5" }) {
            String payload = """
                    {"items":[{"id":"%s","quantity":1}],"fulfillment":"DELIVERY"}
                    """.formatted(id);
            mvc.perform(post("/api/orders/quote").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                            .contentType("application/json").content(payload))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void pagesOrderHistoryWithTheCorrectLinesForEachOrder() throws Exception {
        for (int quantity = 1; quantity <= 11; quantity++) {
            String payload = """
                    {"items":[{"id":"ketchup","quantity":%d},{"id":"margherita","quantity":1}],%s}
                    """.formatted(quantity, ADDRESS);
            mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                            .header("Idempotency-Key", UUID.randomUUID().toString())
                            .contentType("application/json").content(payload))
                    .andExpect(status().isCreated());
        }
        var response = mvc.perform(get("/api/orders").with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orders.length()").value(10))
                .andExpect(jsonPath("$.orders[0].items[0].quantity").value(11))
                .andExpect(jsonPath("$.orders[0].items[1].productId").value("margherita"))
                .andExpect(jsonPath("$.orders[9].items[0].quantity").value(2))
                .andReturn().getResponse();
        String cursor = new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.getContentAsString()).path("next").asText();
        mvc.perform(get("/api/orders").with(user(ALICE).roles("CUSTOMER")).param("before", cursor))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orders.length()").value(1))
                .andExpect(jsonPath("$.orders[0].items[0].quantity").value(1))
                .andExpect(jsonPath("$.next").doesNotExist());
    }

    @Test
    void manuallyEnteredFreeDeliveryWaivesOnlyTheDeliveryFee() throws Exception {
        String payload = """
                {"items":[{"id":"ketchup","quantity":1}],"coupon":" freedel ","fulfillment":"DELIVERY",%s}
                """.formatted(ADDRESS);
        mvc.perform(post("/api/orders/quote").with(user(BOB).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(payload.replace(" freedel ", "")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.deliveryPaise").value(7900))
                .andExpect(jsonPath("$.totalPaise").value(8005))
                .andExpect(jsonPath("$.unavailable.FREEDEL").doesNotExist());
        mvc.perform(post("/api/orders/quote").with(user(BOB).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(payload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.coupon").value("FREEDEL"))
                .andExpect(jsonPath("$.deliveryPaise").value(0)).andExpect(jsonPath("$.totalPaise").value(105));
        mvc.perform(post("/api/orders").with(user(BOB).roles("CUSTOMER")).with(csrf())
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType("application/json").content(payload))
                .andExpect(status().is2xxSuccessful()).andExpect(jsonPath("$.coupon").value("FREEDEL"))
                .andExpect(jsonPath("$.discountPaise").value(0)).andExpect(jsonPath("$.deliveryPaise").value(0))
                .andExpect(jsonPath("$.taxPaise").value(5)).andExpect(jsonPath("$.totalPaise").value(105));
        mvc.perform(post("/api/orders/quote").with(user(BOB).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(payload.replace("\"fulfillment\":\"DELIVERY\"", "\"fulfillment\":\"DINE_IN\"")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.coupon").doesNotExist())
                .andExpect(jsonPath("$.couponError").value("This coupon is only available for delivery orders."));
    }

    @Test
    void firstThreeAndBirthdayAreLimited() throws Exception {
        var today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"));
        String birthday = "{\"day\":" + today.getDayOfMonth() + ",\"month\":" + today.getMonthValue() + "}";
        mvc.perform(post("/api/orders/birthday").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(birthday)).andExpect(status().isNoContent());
        for (String code : new String[]{"SAVE5","FIRST3","FIRST3","FIRST3","FIRST3","SAVE5","BIRTHDAY","BIRTHDAY"}) {
            int count = database.queryForObject("SELECT COUNT(*) FROM customer_order", Integer.class);
            boolean valid = switch (code) {
                case "SAVE5" -> count >= 3;
                case "FIRST3" -> count < 3;
                default -> count == 4;
            };
            var request = mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                    .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json")
                    .content(CHECKOUT.replace("{\"customerId", "{\"coupon\":\"" + code + "\",\"customerId")));
            request.andExpect(valid ? status().isCreated() : status().isBadRequest());
            if (valid) request.andExpect(jsonPath("$.deliveryPaise").value(0));
        }
        assertEquals(5, database.queryForObject("SELECT COUNT(*) FROM customer_order", Integer.class));
        mvc.perform(post("/api/orders/quote").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content("""
                {"items":[{"id":"margherita","quantity":1}],"coupon":"FIRST3","fulfillment":"DELIVERY"}
                """)).andExpect(status().isOk()).andExpect(jsonPath("$.coupon").isEmpty())
                .andExpect(jsonPath("$.unavailable.FIRST3").isNotEmpty())
                .andExpect(jsonPath("$.unavailable.SAVE5").isNotEmpty())
                .andExpect(jsonPath("$.unavailable.BIRTHDAY").isNotEmpty())
                .andExpect(jsonPath("$.couponError").isNotEmpty())
                .andExpect(jsonPath("$.totalPaise").value(39295));
    }

    @Test
    void weeklyDealUsesStrictThresholds() {
        var thu = java.time.LocalDate.of(2026, 12, 10);
        assertEquals(0, OrderService.thursday(thu, 79900));
        assertEquals(30, OrderService.thursday(thu, 109900));
        assertEquals(40, OrderService.thursday(thu, 110000));
        assertEquals(0, OrderService.thursday(thu.plusDays(1), 110000));
    }

    @Test
    void invalidManualCouponKeepsTheBillAndDoesNotDisclosePrivateCodes() throws Exception {
        var payload = """
                {"items":[{"id":"margherita","quantity":1}],"coupon":"UNKNOWN","fulfillment":"DINE_IN"}
                """;
        mvc.perform(post("/api/orders/quote").with(user(BOB).roles("CUSTOMER")).with(csrf())
                .contentType("application/json").content(payload))
                .andExpect(status().isOk()).andExpect(jsonPath("$.couponError").isNotEmpty())
                .andExpect(jsonPath("$.unavailable.FIRST3").doesNotExist())
                .andExpect(jsonPath("$.unavailable.BIG10").isNotEmpty())
                .andExpect(jsonPath("$.unavailable.GANESH50").doesNotExist())
                .andExpect(jsonPath("$.birthdayMissing").value(true))
                .andExpect(jsonPath("$.discountPaise").value(0)).andExpect(jsonPath("$.totalPaise").value(31395));
    }

    @Test
    void reorderUsesTheCurrentCatalogForOwnedNewAndLegacyLines() throws Exception {
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf())
                .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(CHECKOUT))
                .andExpect(status().isCreated());
        String number = database.queryForObject("SELECT order_number FROM customer_order", String.class);
        String endpoint = "/api/orders/" + number + "/reorder";
        database.update("UPDATE order_line SET product_id = NULL, unit_paise = 1");
        mvc.perform(get(endpoint).with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].productId").value("margherita"))
                .andExpect(jsonPath("$.items[0].unitPaise").value(29900))
                .andExpect(jsonPath("$.items[1].productId").value("custom:12:crust-cheese:corn,corn"))
                .andExpect(jsonPath("$.items[1].quantity").value(2));
        database.update("UPDATE order_line SET product_id = 'removed' WHERE line_number = 0");
        mvc.perform(get(endpoint).with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.skipped.length()").value(1));
        mvc.perform(get(endpoint).with(user(BOB).roles("CUSTOMER"))).andExpect(status().isNotFound());
    }

    @Test
    void calculatesCanonicalPricesAndKeepsHistoryPrivate() throws Exception {
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(CHECKOUT))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.items[0].unitPaise").value(29900))
                .andExpect(jsonPath("$.items[1].unitPaise").value(47900))
                .andExpect(jsonPath("$.subtotalPaise").value(125700))
                .andExpect(jsonPath("$.taxPaise").value(6285))
                .andExpect(jsonPath("$.totalPaise").value(131985));
        assertEquals(131985L, database.queryForObject("SELECT total_paise FROM customer_order", Long.class));

        mvc.perform(get("/api/orders").with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.orders.length()").value(1)).andExpect(jsonPath("$.orders[0].address").doesNotExist());
        mvc.perform(get("/api/orders").with(user(BOB).roles("CUSTOMER")).param("before", Long.toString(Long.MAX_VALUE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orders.length()").value(0));
        mvc.perform(get("/api/orders")).andExpect(status().isUnauthorized());
    }

    @Test
    void requiresCsrfAndRejectsInvalidOptions() throws Exception {
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER"))
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(CHECKOUT))
                .andExpect(status().isForbidden());
        var invalid = CHECKOUT.replace("corn,corn", "corn,corn,corn,corn");
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(invalid))
                .andExpect(status().isBadRequest());
        assertEquals(0, database.queryForObject("SELECT count(*) FROM customer_order", Integer.class));
    }

    @Test
    void returnsFieldErrorsWithoutSavingInvalidDeliveryDetails() throws Exception {
        String invalid = CHECKOUT.replace("Test Customer", "Test Customer123")
                .replace("9000000000", "+91 90000 00000abc").replace("500001", "000001");
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(invalid))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.name").exists())
                .andExpect(jsonPath("$.fields.phone").exists())
                .andExpect(jsonPath("$.fields.pin").exists())
                .andExpect(jsonPath("$.fields.street").doesNotExist());
        assertEquals(0, database.queryForObject("SELECT count(*) FROM customer_order", Integer.class));
    }

    @Test
    void acceptsUnicodeNamesAndNormalizesIndianPhoneFormat() throws Exception {
        String valid = CHECKOUT.replace("Test Customer", "ఆదిత్య రావు")
                .replace("9000000000", "+91 (90000) 00000");
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(valid))
                .andExpect(status().isCreated());
        assertEquals("ఆదిత్య రావు", database.queryForObject("SELECT recipient_name FROM customer_order", String.class));
        assertEquals("+919000000000", database.queryForObject("SELECT phone FROM customer_order", String.class));
    }

    @Test
    void scopesSavedAddressesToTheirOwnersAndPricesNewMenuItems() throws Exception {
        String entry = """
                {"label":"Home","address":{"name":"Test Customer","phone":"9000000000",
                    "street":"10 Example Lane","city":"Hyderabad","pin":"500001"}}
                """;
        mvc.perform(post("/api/addresses").with(user(ALICE).roles("CUSTOMER"))
                        .contentType("application/json").content(entry))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/addresses").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .contentType("application/json").content(entry))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.label").value("Home"));
        String addressId = database.queryForObject("SELECT id FROM customer_address", UUID.class).toString();
        mvc.perform(get("/api/addresses").with(user(BOB).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));

        String checkout = """
                {"items":[{"id":"pizza-fries-meal","quantity":1,"unitPaise":1},{"id":"garlic-dip","quantity":1}],
                 "payment":"DELIVERY","fulfillment":"DELIVERY","savedAddressId":"%s"}
                """.formatted(addressId);
        mvc.perform(post("/api/orders").with(user(BOB).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(checkout))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(checkout))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.subtotalPaise").value(43400))
                .andExpect(jsonPath("$.destination.street").value("10 Example Lane"));
    }

    @Test
    void requiresKnownDineInBranchAndReturnsItInOrderHistory() throws Exception {
        String checkout = """
                {"items":[{"id":"margherita","quantity":1}],
                 "payment":"AT_STORE","fulfillment":"DINE_IN","storeId":"bengaluru"}
                """;
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json")
                        .content(checkout.replace("bengaluru", "unknown")))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", UUID.randomUUID()).contentType("application/json").content(checkout))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.destination.city").value("Bengaluru"));
        mvc.perform(get("/api/orders").with(user(ALICE).roles("CUSTOMER")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orders[0].destination.storeId").value("bengaluru"))
                .andExpect(jsonPath("$.orders[0].payment").value("AT_STORE"));
    }

    @Test
    void retriesPlaceOneOrderAndOneConfirmation() throws Exception {
        var key = UUID.randomUUID();
        String receipt = mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", key).contentType("application/json").content(CHECKOUT))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String replay = mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", key).contentType("application/json").content(CHECKOUT))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertEquals(receipt, replay);
        mvc.perform(post("/api/orders").with(user(ALICE).roles("CUSTOMER")).with(csrf().asHeader())
                        .header("Idempotency-Key", key).contentType("application/json")
                        .content(CHECKOUT.replace("corn,corn", "corn")))
                .andExpect(status().isConflict());
        assertEquals(1, database.queryForObject("SELECT count(*) FROM customer_order", Integer.class));
        assertEquals(1, database.queryForObject("SELECT count(*) FROM order_confirmation", Integer.class));

        doThrow(new MailSendException("Local mail fixture")).doNothing().when(mail).send(any(SimpleMailMessage.class));
        confirmations.sendPending();
        assertEquals(1, database.queryForObject("SELECT count(*) FROM order_confirmation WHERE sent_at IS NULL", Integer.class));
        database.update("UPDATE order_confirmation SET next_attempt_at = ?", OffsetDateTime.now().minusMinutes(1));
        confirmations.sendPending();
        assertEquals(1, database.queryForObject("SELECT count(*) FROM order_confirmation WHERE sent_at IS NOT NULL", Integer.class));
        verify(mail, org.mockito.Mockito.times(2)).send(any(SimpleMailMessage.class));
    }
}
