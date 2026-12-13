package com.slicehouse;

import jakarta.servlet.http.Cookie;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static com.slicehouse.CheckoutDeviceIntegrationTest.browserKey;
import static com.slicehouse.CheckoutDeviceIntegrationTest.sign;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:two_factor_test;DB_CLOSE_DELAY=-1",
        "slicehouse.mfa.encryption-key=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
})
class TwoFactorIntegrationTest {
    private static final String EMAIL = "authenticator@example.test";
    private static final String PASSWORD = "test-fixture-password";
    private static final String ORDER = """
            {"items":[{"id":"margherita","quantity":1}],"address":{"name":"Test Customer",
            "phone":"9000000000","street":"10 Example Road","city":"Hyderabad","pin":"500001"},"payment":"DELIVERY"}
            """;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired PasswordEncoder passwords;
    @Autowired ObjectMapper json;
    private KeyPair browser;

    @BeforeEach
    void seed() throws Exception {
        browser = browserKey();
        database.update("DELETE FROM order_confirmation");
        database.update("DELETE FROM order_line");
        database.update("DELETE FROM customer_order");
        database.update("DELETE FROM customer_account");
        database.update("INSERT INTO customer_account (email, display_name, password_hash) VALUES (?, ?, ?)",
                EMAIL, "Test Customer", passwords.encode(PASSWORD));
    }

    @Test
    void matchesRfcTotpExample() {
        assertEquals("287082", AuthenticatorCodes.codeAt("12345678901234567890".getBytes(StandardCharsets.US_ASCII), 1));
    }

    @Test
    void requiresFactorAtSignInAndVerifiesCheckoutWithoutAnAdditionalAuthenticatorPrompt() throws Exception {
        var original = login(new MockHttpSession(), null, false);
        var otherSession = login(new MockHttpSession(), null, false);
        var setup = mvc.perform(post("/api/auth/mfa/setup").session(original).with(csrf().asHeader()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String key = json.readTree(setup).get("secret").asText();
        String initialCode = AuthenticatorCodes.codeAt(decodeBase32(key), Instant.now().getEpochSecond() / 30);
        var enabled = mvc.perform(post("/api/auth/mfa/enable").session(original).with(csrf().asHeader())
                        .contentType("application/json").content(code(initialCode)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var recovery = json.readTree(enabled).get("recoveryCodes");
        assertEquals(8, recovery.size());
        assertFalse(database.queryForObject("SELECT encrypted_secret FROM customer_mfa", String.class).contains(key));
        mvc.perform(get("/api/auth/me").session(otherSession)).andExpect(status().isUnauthorized());

        var challenge = login(new MockHttpSession(), null, true);
        mvc.perform(get("/api/auth/me").session(challenge)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/mfa/status").session(challenge)).andExpect(jsonPath("$.pending").value(true));
        mvc.perform(post("/api/auth/mfa/verify").session(challenge).contentType("application/json").content(code(initialCode)))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/auth/mfa/verify").session(challenge).with(csrf().asHeader())
                        .contentType("application/json").content(code(initialCode)))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("mfa_invalid"));

        var verified = mvc.perform(post("/api/auth/mfa/verify").session(challenge).with(csrf().asHeader())
                        .contentType("application/json").content("""
                                {"code":"%s","remember":true}
                                """.formatted(recovery.get(0).asText())))
                .andExpect(status().isNoContent()).andReturn().getResponse();
        String trusted = verified.getHeaders("Set-Cookie").stream()
                .filter(cookie -> cookie.startsWith("SLICEHOUSE_TRUSTED_DEVICE=")).findFirst().orElseThrow();
        var cookie = new Cookie("SLICEHOUSE_TRUSTED_DEVICE", trusted.split(";", 2)[0].split("=", 2)[1]);
        var trustedLogin = login(new MockHttpSession(), cookie, false);
        mvc.perform(get("/api/auth/me").session(trustedLogin)).andExpect(jsonPath("$.mfaEnabled").value(true));

        UUID order = UUID.randomUUID();
        mvc.perform(post("/api/orders").session(login(new MockHttpSession(), null, true)).with(csrf().asHeader())
                        .header("Idempotency-Key", order).contentType("application/json").content(ORDER))
                .andExpect(status().isUnauthorized());
        placeOrder(trustedLogin, order, 201);
        placeOrder(challenge, order, 200);
        assertEquals(1, database.queryForObject("SELECT count(*) FROM customer_order", Integer.class));
    }

    private void placeOrder(MockHttpSession session, UUID order, int expectedStatus) throws Exception {
        var response = mvc.perform(post("/api/orders/challenge").session(session).with(csrf().asHeader())
                        .header("Idempotency-Key", order).contentType("application/json").content(ORDER))
                .andExpect(status().isOk()).andReturn().getResponse();
        String challenge = json.readTree(response.getContentAsString()).get("challenge").asText();
        mvc.perform(post("/api/orders").session(session).with(csrf().asHeader())
                        .header("Idempotency-Key", order).header("X-Checkout-Challenge", challenge)
                        .header("X-Checkout-Proof", sign(browser, challenge))
                        .contentType("application/json").content(ORDER))
                .andExpect(status().is(expectedStatus));
    }

    private MockHttpSession login(MockHttpSession session, Cookie cookie, boolean pending) throws Exception {
        var request = post("/api/auth/login").session(session).with(csrf().asHeader()).contentType("application/json")
                .header(CheckoutDevice.PUBLIC_KEY_HEADER, Base64.getEncoder().encodeToString(browser.getPublic().getEncoded()))
                .content("""
                        {"email":"%s","password":"%s"}
                        """.formatted(EMAIL, PASSWORD));
        if (cookie != null) request.cookie(cookie);
        var result = mvc.perform(request).andExpect(status().isOk());
        if (pending) result.andExpect(jsonPath("$.mfaRequired").value(true));
        else result.andExpect(jsonPath("$.email").value(EMAIL));
        var updated = (MockHttpSession) result.andReturn().getRequest().getSession(false);
        assertNotNull(updated);
        return updated;
    }

    private static String code(String code) {
        return """
                {"code":"%s"}
                """.formatted(code);
    }

    private static byte[] decodeBase32(String text) {
        var bytes = new ByteArrayOutputStream();
        int bits = 0;
        int value = 0;
        for (int character : text.chars().toArray()) {
            value = (value << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(character);
            bits += 5;
            if (bits >= 8) {
                bits -= 8;
                bytes.write((value >> bits) & 255);
            }
        }
        return bytes.toByteArray();
    }
}
