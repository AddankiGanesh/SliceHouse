package com.slicehouse;

import java.time.OffsetDateTime;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:password_recovery_test;DB_CLOSE_DELAY=-1",
        "slicehouse.mail.from=accounts@example.test",
        "slicehouse.public-origin=http://localhost:5173"
})
class PasswordRecoveryIntegrationTest {
    private static final String EMAIL = "password-customer@example.test";
    private static final String ORIGINAL = "original-example-password";
    private static final String REPLACEMENT = "replacement-example-password";
    private static final Pattern LINK = Pattern.compile("http://localhost:5173/#reset-password=([A-Za-z0-9_-]{43})");

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate database;
    @Autowired PasswordEncoder passwords;
    @MockitoBean JavaMailSender mail;

    @BeforeEach
    void seed() {
        database.update("DELETE FROM password_reset");
        database.update("DELETE FROM customer_account");
        database.update("INSERT INTO customer_account(email, display_name, password_hash) VALUES (?, ?, ?)",
                EMAIL, "Password Test Customer", passwords.encode(ORIGINAL));
        database.update("INSERT INTO customer_account(email, display_name) VALUES (?, ?)",
                "google-only@example.test", "Google Only Test Customer");
    }

    @Test
    void resetsOnceAndRevokesExistingSessions() throws Exception {
        var firstSession = new MockHttpSession();
        var secondSession = new MockHttpSession();
        login(firstSession, ORIGINAL, 200);
        login(secondSession, ORIGINAL, 200);
        mvc.perform(get("/api/auth/me").session(firstSession)).andExpect(status().isOk());

        String token = requestLink();
        assertFalse(database.queryForObject("SELECT token_hash FROM password_reset", String.class).contains(token));
        reset(token, 204);
        reset(token, 400);
        assertEquals(0, database.queryForObject("SELECT count(*) FROM password_reset", Integer.class));
        mvc.perform(get("/api/auth/me").session(firstSession)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/orders").session(secondSession)).andExpect(status().isUnauthorized());
        login(new MockHttpSession(), ORIGINAL, 401);
        login(new MockHttpSession(), REPLACEMENT, 200);
    }

    @Test
    void expiredLinksAndMissingCsrfAreRejected() throws Exception {
        mvc.perform(post("/api/auth/password/forgot").contentType("application/json").content(emailJson(EMAIL)))
                .andExpect(status().isForbidden());
        String token = requestLink();
        database.update("UPDATE password_reset SET expires_at = ?", OffsetDateTime.now().minusMinutes(1));
        reset(token, 400);
        login(new MockHttpSession(), ORIGINAL, 200);
    }

    @Test
    void unknownAndGoogleOnlyAccountsReceiveTheSameBrowserResponse() throws Exception {
        request("unknown@example.test");
        request("google-only@example.test");
        verify(mail, after(300).never()).send(org.mockito.ArgumentMatchers.any(SimpleMailMessage.class));
        assertEquals(0, database.queryForObject("SELECT count(*) FROM password_reset", Integer.class));
    }

    private String requestLink() throws Exception {
        request(EMAIL);
        var message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail, timeout(5000)).send(message.capture());
        assertEquals(EMAIL, message.getValue().getTo()[0]);
        var link = LINK.matcher(message.getValue().getText());
        assertTrue(link.find());
        return link.group(1);
    }

    private void request(String email) throws Exception {
        mvc.perform(post("/api/auth/password/forgot").with(csrf().asHeader()).contentType("application/json")
                .content(emailJson(email))).andExpect(status().isAccepted());
    }

    private void reset(String token, int expected) throws Exception {
        mvc.perform(post("/api/auth/password/reset").with(csrf().asHeader()).contentType("application/json")
                .content("""
                        {"token":"%s","password":"%s"}
                        """.formatted(token, REPLACEMENT))).andExpect(status().is(expected));
    }

    private void login(MockHttpSession session, String password, int expected) throws Exception {
        mvc.perform(post("/api/auth/login").session(session).with(csrf().asHeader()).contentType("application/json")
                .content("""
                        {"email":"%s","password":"%s"}
                        """.formatted(EMAIL, password))).andExpect(status().is(expected));
    }

    private static String emailJson(String email) {
        return """
                {"email":"%s"}
                """.formatted(email);
    }
}
