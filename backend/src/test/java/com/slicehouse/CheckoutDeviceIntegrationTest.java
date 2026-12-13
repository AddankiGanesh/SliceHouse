package com.slicehouse;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:checkout_device_test;DB_CLOSE_DELAY=-1",
        "slicehouse.public-origin=https://store.example.test"
})
@AutoConfigureMockMvc
class CheckoutDeviceIntegrationTest {
    private static final String ORIGIN = "https://store.example.test";
    private static final String CHECKOUT = """
            {"items":[{"id":"margherita","quantity":1}],"fulfillment":"DINE_IN",
             "storeId":"bengaluru","payment":"AT_STORE"}
            """;
    private static final String EMAIL = "device-customer@example.test";
    private static final String PASSWORD = "example-device-password";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired ObjectMapper mapper;
    @Autowired PasswordEncoder passwords;

    @BeforeEach
    void seed() {
        database.update("DELETE FROM order_confirmation");
        database.update("DELETE FROM order_line");
        database.update("DELETE FROM customer_order");
        database.update("DELETE FROM customer_account");
        database.update("INSERT INTO customer_account(email, display_name, password_hash) VALUES (?, ?, ?)",
                EMAIL, "Device Test Customer", passwords.encode(PASSWORD));
    }

    @Test
    void challengeBindsToTheSignedInBrowserAndExactCheckoutAndIsConsumedOnce() throws Exception {
        var browser = browserKey();
        var signedIn = login(browser);
        var otherSession = login(browser);
        var orderKey = UUID.randomUUID().toString();
        mvc.perform(request("/api/orders/challenge", signedIn, orderKey, CHECKOUT)
                .header("Origin", "https://unrelated.example.test")).andExpect(status().isForbidden());
        String challenge = challenge(signedIn, orderKey);
        var validProof = sign(browser, challenge);

        mvc.perform(request("/api/orders", signedIn, orderKey, CHECKOUT)).andExpect(status().isForbidden());
        mvc.perform(place(signedIn, orderKey, CHECKOUT, challenge, sign(browserKey(), challenge)))
                .andExpect(status().isForbidden());
        mvc.perform(place(otherSession, orderKey, CHECKOUT, challenge, validProof)).andExpect(status().isForbidden());
        mvc.perform(place(signedIn, orderKey, CHECKOUT.replace("quantity\":1", "quantity\":2"), challenge, validProof))
                .andExpect(status().isForbidden());
        mvc.perform(place(signedIn, UUID.randomUUID().toString(), CHECKOUT, challenge, validProof))
                .andExpect(status().isForbidden());
        mvc.perform(place(signedIn, orderKey, CHECKOUT, challenge, validProof)).andExpect(status().isCreated());
        mvc.perform(place(signedIn, orderKey, CHECKOUT, challenge, validProof)).andExpect(status().isForbidden());

        String retry = challenge(signedIn, orderKey);
        mvc.perform(place(signedIn, orderKey, CHECKOUT, retry, sign(browser, retry))).andExpect(status().isOk());
        assertEquals(1, database.queryForObject("SELECT count(*) FROM customer_order", Integer.class));
    }

    @Test
    void healthIsPublicAndActiveSessionsHaveAnAbsoluteDeadline() throws Exception {
        var response = mvc.perform(get("/health")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andExpect(jsonPath("$.status").value("up"))
                .andReturn();
        assertNull(response.getRequest().getSession(false));
        var session = login(browserKey()).session();
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isOk());
        session.setAttribute(CustomerSessions.EXPIRES_AT, Instant.now().minusSeconds(1));
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isUnauthorized());
    }

    private SignedIn login(KeyPair browser) throws Exception {
        var session = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(session).with(csrf()).contentType("application/json")
                .header(CheckoutDevice.PUBLIC_KEY_HEADER, Base64.getEncoder().encodeToString(browser.getPublic().getEncoded()))
                .content(mapper.writeValueAsBytes(java.util.Map.of("email", EMAIL, "password", PASSWORD))))
                .andExpect(status().isOk());
        var result = mvc.perform(get("/api/auth/csrf").session(session)).andExpect(status().isOk()).andReturn();
        var csrf = mapper.readTree(result.getResponse().getContentAsString());
        return new SignedIn(session, csrf.get("headerName").asText(), csrf.get("token").asText());
    }

    private String challenge(SignedIn signedIn, String key) throws Exception {
        var result = mvc.perform(request("/api/orders/challenge", signedIn, key, CHECKOUT).header("Origin", ORIGIN))
                .andExpect(status().isOk()).andReturn();
        return mapper.readTree(result.getResponse().getContentAsString()).get("challenge").asText();
    }

    private MockHttpServletRequestBuilder request(String path, SignedIn signedIn, String key, String checkout) {
        return post(path).session(signedIn.session()).header(signedIn.header(), signedIn.token())
                .header("Idempotency-Key", key).contentType("application/json").content(checkout);
    }

    private MockHttpServletRequestBuilder place(SignedIn signedIn, String key, String checkout, String challenge, String proof) {
        return request("/api/orders", signedIn, key, checkout).header("Origin", ORIGIN)
                .header("X-Checkout-Challenge", challenge).header("X-Checkout-Proof", proof);
    }

    static KeyPair browserKey() throws Exception {
        var generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        return generator.generateKeyPair();
    }

    static String sign(KeyPair browser, String challenge) throws Exception {
        var signature = Signature.getInstance("SHA256withECDSAinP1363Format");
        signature.initSign(browser.getPrivate());
        signature.update(("slicehouse-checkout:" + challenge).getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(signature.sign());
    }

    private record SignedIn(MockHttpSession session, String header, String token) {}
}
