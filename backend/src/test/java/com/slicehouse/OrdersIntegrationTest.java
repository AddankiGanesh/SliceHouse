package com.slicehouse;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
