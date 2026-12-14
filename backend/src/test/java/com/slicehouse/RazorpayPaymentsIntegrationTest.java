package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:razorpay_test;DB_CLOSE_DELAY=-1",
        "SLICEHOUSE_RAZORPAY_KEY_ID=rzp_test_Fixture",
        "SLICEHOUSE_RAZORPAY_KEY_SECRET=checkout-test-secret",
        "SLICEHOUSE_RAZORPAY_WEBHOOK_SECRET=webhook-test-secret"
})
@AutoConfigureMockMvc
class RazorpayPaymentsIntegrationTest {
    private static final String OWNER = "paying@example.test";
    private static final String OTHER = "other@example.test";
    private static final String GATEWAY_ORDER = "order_Example";
    private static final String PAYMENT = "pay_Example";
    private static final long TOTAL = 39295;
    private static final String CHECKOUT = """
            {"items":[{"id":"margherita","quantity":1}],"payment":"RAZORPAY","expectedTotalPaise":39295,
             "address":{"name":"Test Customer","phone":"9000000000","street":"10 Example Lane","city":"Hyderabad","pin":"500001"}}
            """;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired ObjectMapper mapper;
    @MockitoBean CheckoutDevice devices;
    @MockitoSpyBean RazorpayGateway gateway;

    @BeforeEach
    void seed() {
        database.update("DELETE FROM razorpay_webhook_event");
        database.update("DELETE FROM order_confirmation");
        database.update("DELETE FROM order_line");
        database.update("DELETE FROM customer_order");
        database.update("DELETE FROM customer_account");
        for (String email : new String[]{OWNER, OTHER}) {
            database.update("INSERT INTO customer_account (email, display_name) VALUES (?, 'Payment Fixture')", email);
        }
        doReturn(GATEWAY_ORDER).when(gateway).createOrder(anyString(), anyLong());
    }

    @Test
    void waitsForCapturedMatchingPaymentAndQueuesOneReceipt() throws Exception {
        String number = start();
        assertEquals(0, receiptCount());
        mvc.perform(get("/api/orders").with(user(OWNER).roles("CUSTOMER")))
                .andExpect(jsonPath("$.orders.length()").value(0));

        String signature = hmac("checkout-test-secret", GATEWAY_ORDER + "|" + PAYMENT);
        confirm(number, OWNER, "0".repeat(64), 403);
        confirm(number, OTHER, signature, 404);
        doReturn(payment(TOTAL, "INR", "authorized")).when(gateway).payment(PAYMENT);
        confirm(number, OWNER, signature, 409);
        doReturn(payment(TOTAL - 1, "INR", "captured")).when(gateway).payment(PAYMENT);
        confirm(number, OWNER, signature, 409);
        doReturn(payment(TOTAL, "USD", "captured")).when(gateway).payment(PAYMENT);
        confirm(number, OWNER, signature, 409);
        assertEquals(0, receiptCount());

        doReturn(payment(TOTAL, "INR", "captured")).when(gateway).payment(PAYMENT);
        confirm(number, OWNER, signature, 200);
        confirm(number, OWNER, signature, 200);
        mvc.perform(get("/api/orders").with(user(OWNER).roles("CUSTOMER")))
                .andExpect(jsonPath("$.orders[0].orderNumber").value(number))
                .andExpect(jsonPath("$.orders[0].razorpayMode").value("test"));
        assertEquals(1, receiptCount());
    }

    @Test
    void authenticatesWebhookAndRecoversPaymentWhenBrowserCallbackIsMissing() throws Exception {
        String number = start();
        doReturn(payment(TOTAL, "INR", "captured")).when(gateway).payment(PAYMENT);
        String body = """
                {"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_Example","order_id":"order_Example"}}}}
                """;
        String signature = hmac("webhook-test-secret", body);
        webhook(body + " ", signature, 403);
        assertEquals(0, receiptCount());
        webhook(body, signature, 204);
        webhook(body, signature, 204);
        mvc.perform(post("/api/orders/{number}/check-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orderNumber").value(number));
        assertEquals(1, receiptCount());
        assertEquals(1, database.queryForObject("SELECT COUNT(*) FROM razorpay_webhook_event", Integer.class));
        verify(gateway).payment(PAYMENT);
    }

    @Test
    void resumesOnlyTheOwnedOriginalPaymentAndWaitsForActiveAttempts() throws Exception {
        String number = start();
        doReturn(List.of()).when(gateway).orderPayments(GATEWAY_ORDER);
        mvc.perform(post("/api/orders/{number}/check-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PAYMENT_RETRYABLE"));
        mvc.perform(post("/api/orders/{number}/resume-payment", number).with(user(OTHER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/orders/{number}/resume-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.razorpayOrderId").value(GATEWAY_ORDER));
        doReturn(List.of(payment(TOTAL, "INR", "authorized"))).when(gateway).orderPayments(GATEWAY_ORDER);
        mvc.perform(post("/api/orders/{number}/resume-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.razorpayOrderId").doesNotExist());
        doReturn(List.of(payment(TOTAL, "INR", "captured"))).when(gateway).orderPayments(GATEWAY_ORDER);
        mvc.perform(post("/api/orders/{number}/resume-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orderNumber").value(number));
        verify(gateway, times(1)).createOrder(number, TOTAL);
        assertEquals(1, receiptCount());
    }

    @Test
    void retriesFailedSetupWithTheSamePendingOrderAndCanRecoverWithoutAWebhook() throws Exception {
        UUID key = UUID.randomUUID();
        doThrow(new ResponseStatusException(HttpStatus.BAD_GATEWAY)).doReturn(GATEWAY_ORDER)
                .when(gateway).createOrder(anyString(), anyLong());
        doReturn(List.of()).when(gateway).orderPayments(GATEWAY_ORDER);

        mvc.perform(create(key)).andExpect(status().isBadGateway());
        String number = database.queryForObject("SELECT order_number FROM customer_order", String.class);
        mvc.perform(create(key)).andExpect(status().isOk()).andExpect(jsonPath("$.pendingOrder").value(number));
        assertEquals(0, receiptCount());
        assertEquals(1, database.queryForObject("SELECT COUNT(*) FROM customer_order", Long.class));
        verify(gateway, times(2)).createOrder(number, TOTAL);

        doReturn(List.of(payment(TOTAL, "INR", "captured"))).when(gateway).orderPayments(GATEWAY_ORDER);
        mvc.perform(post("/api/orders/{number}/check-payment", number).with(user(OWNER).roles("CUSTOMER")).with(csrf()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orderNumber").value(number));
        assertEquals(1, receiptCount());
    }

    private String start() throws Exception {
        var response = mvc.perform(create(UUID.randomUUID()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.razorpayOrderId").value(GATEWAY_ORDER))
                .andExpect(jsonPath("$.razorpayMode").value("test"))
                .andExpect(jsonPath("$.amount").value(TOTAL)).andExpect(jsonPath("$.keySecret").doesNotExist())
                .andReturn().getResponse();
        String number = mapper.readTree(response.getContentAsString()).get("pendingOrder").asText();
        verify(gateway).createOrder(number, TOTAL);
        return number;
    }

    private MockHttpServletRequestBuilder create(UUID key) {
        return post("/api/orders").with(user(OWNER).roles("CUSTOMER")).with(csrf())
                .header("Idempotency-Key", key).contentType("application/json").content(CHECKOUT);
    }

    private void confirm(String number, String email, String signature, int expected) throws Exception {
        mvc.perform(post("/api/orders/{number}/confirm-payment", number).with(user(email).roles("CUSTOMER")).with(csrf())
                        .contentType("application/json").content(mapper.writeValueAsBytes(Map.of(
                                "razorpay_order_id", GATEWAY_ORDER, "razorpay_payment_id", PAYMENT,
                                "razorpay_signature", signature, "paid", true))))
                .andExpect(status().is(expected));
    }

    private void webhook(String body, String signature, int expected) throws Exception {
        mvc.perform(post(RazorpayWebhook.PATH).header("X-Razorpay-Signature", signature)
                        .header("X-Razorpay-Event-Id", "evt_fixture").contentType("application/json").content(body))
                .andExpect(status().is(expected));
    }

    private long receiptCount() {
        return database.queryForObject("SELECT COUNT(*) FROM order_confirmation", Long.class);
    }

    private static RazorpayGateway.GatewayPayment payment(long amount, String currency, String status) {
        return new RazorpayGateway.GatewayPayment(PAYMENT, GATEWAY_ORDER, amount, currency, status, 0L);
    }

    static String hmac(String key, String body) throws Exception {
        var mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }
}
