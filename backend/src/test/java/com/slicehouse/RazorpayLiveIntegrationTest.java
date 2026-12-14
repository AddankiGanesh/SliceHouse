package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static com.slicehouse.RazorpayPaymentsIntegrationTest.hmac;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:razorpay_live_test;DB_CLOSE_DELAY=-1",
        "SLICEHOUSE_RAZORPAY_KEY_ID=rzp_live_Fixture",
        "SLICEHOUSE_RAZORPAY_KEY_SECRET=fixture-live-key-secret",
        "SLICEHOUSE_RAZORPAY_WEBHOOK_SECRET=fixture-live-webhook-secret"
})
@AutoConfigureMockMvc
class RazorpayLiveIntegrationTest {
    private static final String EMAIL = "live-customer@example.test";
    private static final String TEST_NUMBER = "e57239ad-6e7f-4268-a320-c932ea082fed";
    private static final long TOTAL = 39295;
    private static final String CHECKOUT = """
            {"items":[{"id":"margherita","quantity":1}],"payment":"RAZORPAY","expectedTotalPaise":39295,
             "address":{"name":"Test Customer","phone":"9000000000","street":"10 Example Lane","city":"Hyderabad","pin":"500001"}%s}
            """;
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired ObjectMapper mapper;
    @MockitoBean CheckoutDevice devices;
    @MockitoSpyBean RazorpayGateway gateway;

    @Test
    void activatesLiveCheckoutFromTheKeyAndKeepsTestPaymentsSeparate() throws Exception {
        database.update("INSERT INTO customer_account (email, display_name) VALUES (?, 'Live Fixture')", EMAIL);
        database.update("""
                INSERT INTO customer_order (order_number, customer_id, idempotency_key, request_hash, placed_at, payment,
                  recipient_name, phone, street, city, pin, subtotal_paise, tax_paise, total_paise, razorpay_order_id)
                VALUES (?, (SELECT id FROM customer_account WHERE email = ?), ?, 'fixture', CURRENT_TIMESTAMP, 'RAZORPAY',
                  'Test Customer', '9000000000', '10 Example Lane', 'Hyderabad', '500001', 29900, 1495, 39295, 'order_PriorTest')
                """, TEST_NUMBER, EMAIL, UUID.randomUUID().toString());

        mvc.perform(customerPost("/api/orders/quote").content("""
                {"items":[{"id":"margherita","quantity":1}],"fulfillment":"DELIVERY"}
                """)).andExpect(status().isOk()).andExpect(jsonPath("$.razorpayMode").value("live"))
                .andExpect(jsonPath("$.razorpayTest").value(false));
        mvc.perform(create("")).andExpect(status().isConflict());
        mvc.perform(create(",\"razorpayMode\":\"test\"")).andExpect(status().isConflict());
        mvc.perform(customerPost("/api/orders/" + TEST_NUMBER + "/check-payment"))
                .andExpect(status().isConflict());
        webhook("order_PriorTest", "pay_TestPayment", "fixture-live-webhook-secret", "evt_previous", 204);
        verify(gateway, never()).payment(anyString());
        verify(gateway, never()).createOrder(anyString(), eq(TOTAL));

        doReturn("order_LiveFixture").when(gateway).createOrder(anyString(), eq(TOTAL));
        var response = mvc.perform(create(",\"razorpayMode\":\"live\""))
                .andExpect(status().isOk()).andExpect(jsonPath("$.razorpayMode").value("live"))
                .andExpect(jsonPath("$.keyId").value("rzp_live_Fixture")).andReturn().getResponse();
        String number = mapper.readTree(response.getContentAsString()).get("pendingOrder").asText();
        assertEquals("LIVE", database.queryForObject("SELECT razorpay_mode FROM customer_order WHERE order_number = ?", String.class, number));
        webhook("order_LiveFixture", "pay_LiveFixture", "fixture-test-webhook-secret", "evt_live", 403);
        verify(gateway, never()).payment(anyString());

        doReturn(new RazorpayGateway.GatewayPayment("pay_LiveFixture", "order_LiveFixture", TOTAL, "INR", "captured", 0L))
                .when(gateway).payment("pay_LiveFixture");
        webhook("order_LiveFixture", "pay_LiveFixture", "fixture-live-webhook-secret", "evt_live", 204);
        String signature = hmac("fixture-live-key-secret", "order_LiveFixture|pay_LiveFixture");
        mvc.perform(customerPost("/api/orders/" + number + "/confirm-payment")
                .content(mapper.writeValueAsBytes(Map.of("razorpay_order_id", "order_LiveFixture",
                        "razorpay_payment_id", "pay_LiveFixture", "razorpay_signature", signature))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.razorpayMode").value("live"));
        assertEquals(1, database.queryForObject("SELECT COUNT(*) FROM order_confirmation", Integer.class));

        database.update("UPDATE customer_order SET razorpay_payment_id = 'pay_TestPayment' WHERE order_number = ?", TEST_NUMBER);
        mvc.perform(get("/api/orders").with(user(EMAIL).roles("CUSTOMER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.orders[0].razorpayMode").value("live"))
                .andExpect(jsonPath("$.orders[1].razorpayMode").value("test"));
    }

    private MockHttpServletRequestBuilder create(String mode) {
        return customerPost("/api/orders").header("Idempotency-Key", UUID.randomUUID()).content(CHECKOUT.formatted(mode));
    }

    private MockHttpServletRequestBuilder customerPost(String path) {
        return post(path).with(user(EMAIL).roles("CUSTOMER")).with(csrf()).contentType("application/json");
    }

    private void webhook(String orderId, String paymentId, String secret, String eventId, int expected) throws Exception {
        String body = """
                {"event":"payment.captured","payload":{"payment":{"entity":{"id":"%s","order_id":"%s"}}}}
                """.formatted(paymentId, orderId);
        mvc.perform(post(RazorpayWebhook.PATH).contentType("application/json").content(body)
                .header("X-Razorpay-Event-Id", eventId).header("X-Razorpay-Signature", hmac(secret, body)))
                .andExpect(status().is(expected));
    }
}
