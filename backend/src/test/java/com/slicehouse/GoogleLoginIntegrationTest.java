package com.slicehouse;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.util.UriComponentsBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ActiveProfiles("google")
@AutoConfigureMockMvc
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:google_flow_test;DB_CLOSE_DELAY=-1",
        "spring.security.oauth2.client.registration.google.client-id=local-test-client",
        "spring.security.oauth2.client.registration.google.client-secret=local-test-secret"
})
class GoogleLoginIntegrationTest {
    private static final String CALLBACK = "http://localhost:5173/api/auth/google/callback";
    private static final String PASSWORD = "sample-password-for-tests";
    private static final AtomicReference<Profile> identity = new AtomicReference<>();
    private static HttpServer provider;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired PasswordEncoder passwords;

    @DynamicPropertySource
    static void providerEndpoints(DynamicPropertyRegistry properties) throws Exception {
        var key = new RSAKeyGenerator(2048).keyID("google-test-key").generate();
        provider = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        provider.createContext("/keys", exchange ->
                json(exchange, "{\"keys\":[" + key.toPublicJWK().toJSONString() + "]}"));
        provider.createContext("/userinfo", exchange ->
                json(exchange, "{\"sub\":\"" + identity.get().subject + "\"}"));
        provider.createContext("/token", exchange -> {
            try {
                var account = identity.get();
                var now = Instant.now();
                var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(),
                        new JWTClaimsSet.Builder().issuer("https://accounts.google.com").subject(account.subject)
                                .audience("local-test-client").issueTime(Date.from(now))
                                .expirationTime(Date.from(now.plusSeconds(300))).claim("nonce", account.nonce)
                                .claim("name", "Google Test Account").claim("email", account.email)
                                .claim("email_verified", account.verified).build());
                jwt.sign(new RSASSASigner(key));
                json(exchange, """
                        {"access_token":"test-access-token","token_type":"Bearer","expires_in":300,
                        "scope":"openid profile email","id_token":"%s"}
                        """.formatted(jwt.serialize()));
            } catch (Exception exception) {
                throw new IOException(exception);
            }
        });
        provider.start();
        String origin = "http://127.0.0.1:" + provider.getAddress().getPort();
        properties.add("spring.security.oauth2.client.provider.google.token-uri", () -> origin + "/token");
        properties.add("spring.security.oauth2.client.provider.google.jwk-set-uri", () -> origin + "/keys");
        properties.add("spring.security.oauth2.client.provider.google.user-info-uri", () -> origin + "/userinfo");
    }

    @AfterAll
    static void stopProvider() {
        if (provider != null) provider.stop(0);
    }

    @BeforeEach
    void seed() {
        database.update("DELETE FROM google_identity");
        database.update("DELETE FROM customer_account");
        database.update("INSERT INTO customer_account (email, display_name, password_hash) VALUES (?, ?, ?)",
                "existing@gmail.com", "Existing Customer", passwords.encode(PASSWORD));
    }

    @Test
    void returnsCheckoutWithLocalCookieSessionAndNoPasswordAccount() throws Exception {
        mvc.perform(get("/api/auth/providers")).andExpect(jsonPath("$.google").value(true));
        var session = new MockHttpSession();
        var flow = begin(session, """
                {"destination":"CHECKOUT","link":false}
                """);
        String before = session.getId();
        finish(session, flow, "new-subject", "test-customer@gmail.com", true, "success", "checkout");
        assertNotEquals(before, session.getId());
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("test-customer@gmail.com"))
                .andExpect(jsonPath("$.googleLinked").value(true));
        mvc.perform(get("/api/orders").session(session)).andExpect(status().isOk());
        assertEquals(1, database.queryForObject("SELECT count(*) FROM customer_account WHERE password_hash IS NULL", Integer.class));
    }

    @Test
    void emailCollisionNeedsExplicitAuthenticatedLink() throws Exception {
        var guest = new MockHttpSession();
        var attemptedLogin = begin(guest, "{\"destination\":\"PROFILE\"}");
        finish(guest, attemptedLogin, "linkable", "existing@gmail.com", true, "existing-account", "profile");
        mvc.perform(get("/api/auth/me").session(guest)).andExpect(status().isUnauthorized());

        var existing = new MockHttpSession();
        mvc.perform(post("/api/auth/login").session(existing).with(csrf().asHeader()).contentType("application/json")
                .content("{\"email\":\"existing@gmail.com\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/google/start").session(existing).with(csrf().asHeader()).contentType("application/json")
                .content("{\"destination\":\"PROFILE\",\"link\":true,\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized());
        var link = begin(existing, "{\"destination\":\"PROFILE\",\"link\":true,\"password\":\"" + PASSWORD + "\"}");
        finish(existing, link, "linkable", "existing@gmail.com", true, "linked", "profile");
        mvc.perform(get("/api/auth/me").session(existing)).andExpect(jsonPath("$.googleLinked").value(true));
        assertEquals(1, database.queryForObject("SELECT count(*) FROM customer_account", Integer.class));

        var returning = new MockHttpSession();
        var returnFlow = begin(returning, "{\"destination\":\"PROFILE\"}");
        finish(returning, returnFlow, "linkable", "changed-address@gmail.com", true, "success", "profile");
        mvc.perform(get("/api/auth/me").session(returning)).andExpect(jsonPath("$.email").value("existing@gmail.com"));
    }

    @Test
    void requiresCsrfAndRejectsTheWrongCallbackState() throws Exception {
        mvc.perform(post("/api/auth/google/start").contentType("application/json")
                .content("{\"destination\":\"PROFILE\"}")).andExpect(status().isForbidden());
        var session = new MockHttpSession();
        begin(session, "{\"destination\":\"PROFILE\"}");
        mvc.perform(get(CALLBACK).session(session).param("code", "test-code").param("state", "wrong-state"))
                .andExpect(status().isSeeOther()).andExpect(header().string("Location", "/?google=failed&return=profile"));
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isUnauthorized());
    }

    @Test
    void rejectsUnverifiedEmailAndMismatchedNonce() throws Exception {
        var unverified = new MockHttpSession();
        var flow = begin(unverified, "{\"destination\":\"PROFILE\"}");
        finish(unverified, flow, "unverified", "unverified@gmail.com", false, "unverified-email", "profile");
        mvc.perform(get("/api/auth/me").session(unverified)).andExpect(status().isUnauthorized());

        var invalidNonce = new MockHttpSession();
        var legitimate = begin(invalidNonce, "{\"destination\":\"PROFILE\"}");
        finish(invalidNonce, new Flow(legitimate.state, "wrong-nonce"), "valid-subject",
                "verified@gmail.com", true, "failed", "profile");
        mvc.perform(get("/api/auth/me").session(invalidNonce)).andExpect(status().isUnauthorized());
        assertEquals(0, database.queryForObject("SELECT count(*) FROM google_identity", Integer.class));
    }

    @Test
    void googleSignInAlsoRequiresAuthenticatorForAnEnrolledAccount() throws Exception {
        Long id = database.queryForObject("SELECT id FROM customer_account WHERE email = ?", Long.class, "existing@gmail.com");
        database.update("INSERT INTO google_identity (subject, customer_id) VALUES (?, ?)", "google-with-mfa", id);
        database.update("INSERT INTO customer_mfa (customer_id, encrypted_secret, last_counter) VALUES (?, ?, ?)",
                id, "existing-encrypted-key", 0);
        String backup = "ABCDEFABCDEFABCDEFABCDEF";
        database.update("INSERT INTO customer_mfa_backup (customer_id, code_hash) VALUES (?, ?)", id, AuthenticatorCodes.hash(backup));

        var session = new MockHttpSession();
        var flow = begin(session, "{\"destination\":\"CHECKOUT\"}");
        session = finish(session, flow, "google-with-mfa", "existing@gmail.com", true, "mfa-required", "checkout");
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/mfa/verify").session(session).with(csrf().asHeader()).contentType("application/json")
                        .content("{\"code\":\"" + backup + "\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/auth/me").session(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("existing@gmail.com"));
    }

    private Flow begin(MockHttpSession session, String body) throws Exception {
        mvc.perform(post("/api/auth/google/start").session(session).with(csrf().asHeader())
                        .contentType("application/json").content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.url").value("/api/auth/google/authorize/google"));
        String redirect = mvc.perform(get("/api/auth/google/authorize/google").session(session))
                .andExpect(status().isFound()).andReturn().getResponse().getRedirectedUrl();
        var url = UriComponentsBuilder.fromUriString(Objects.requireNonNull(redirect)).build();
        assertEquals("accounts.google.com", url.getHost());
        var params = url.getQueryParams();
        assertEquals(CALLBACK, URLDecoder.decode(params.getFirst("redirect_uri"), StandardCharsets.UTF_8));
        assertEquals("S256", params.getFirst("code_challenge_method"));
        assertNotNull(params.getFirst("code_challenge"));
        assertNotNull(params.getFirst("nonce"));
        return new Flow(URLDecoder.decode(params.getFirst("state"), StandardCharsets.UTF_8),
                URLDecoder.decode(params.getFirst("nonce"), StandardCharsets.UTF_8));
    }

    private MockHttpSession finish(MockHttpSession session, Flow flow, String subject, String email, boolean verified,
                        String result, String target) throws Exception {
        identity.set(new Profile(subject, email, verified, flow.nonce));
        return (MockHttpSession) mvc.perform(get(CALLBACK).session(session).param("code", "test-code").param("state", flow.state))
                .andExpect(status().isSeeOther()).andExpect(header().string("Location", "/?google=" + result + "&return=" + target))
                .andReturn().getRequest().getSession(false);
    }

    private static void json(HttpExchange exchange, String value) throws IOException {
        var bytes = value.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        try (var response = exchange.getResponseBody()) { response.write(bytes); }
    }

    private record Flow(String state, String nonce) {}
    private record Profile(String subject, String email, boolean verified, String nonce) {}
}
