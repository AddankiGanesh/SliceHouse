package com.slicehouse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth/password")
class PasswordRecovery {
    private static final Logger log = LoggerFactory.getLogger(PasswordRecovery.class);
    private final SecureRandom random = new SecureRandom();
    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final PasswordEncoder passwords;
    private final AuthRateLimits limits;
    private final TaskExecutor executor;
    private final ObjectProvider<JavaMailSender> mail;
    private final String sender;
    private final URI origin;

    PasswordRecovery(JdbcTemplate database, TransactionTemplate transactions, PasswordEncoder passwords,
                     AuthRateLimits limits, @Qualifier("applicationTaskExecutor") TaskExecutor executor,
                     ObjectProvider<JavaMailSender> mail, @Value("${slicehouse.mail.from:}") String sender,
                     @Value("${slicehouse.public-origin:}") String origin) {
        this.database = database;
        this.transactions = transactions;
        this.passwords = passwords;
        this.limits = limits;
        this.executor = executor;
        this.mail = mail;
        this.sender = sender;
        this.origin = origin.isBlank() ? null : publicOrigin(origin);
    }

    @PostMapping("/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void forgot(@Valid @RequestBody Forgot body, HttpServletRequest request) {
        String email = body.email().strip().toLowerCase(Locale.ROOT);
        limits.check("forgot-ip", request.getRemoteAddr(), 20);
        try {
            limits.check("forgot-email", email, 3);
            String requestId = MDC.get("requestId");
            String traceId = MDC.get("traceId");
            executor.execute(() -> {
                try (var requestContext = MDC.putCloseable("requestId", requestId);
                     var traceContext = MDC.putCloseable("traceId", traceId)) {
                    try {
                        issueAndSend(email);
                    } catch (RuntimeException failure) {
                        log.atError().addKeyValue("event", "password_reset_failed")
                                .addKeyValue("exception.type", failure.getClass().getName()).log("Password reset could not be processed");
                    }
                }
            });
        } catch (TaskRejectedException | ResponseStatusException exception) {
            // The browser receives the same response for each eligible email and address limit.
        }
    }

    @PostMapping("/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody Reset body, HttpServletRequest request) {
        limits.check("password-reset-ip", request.getRemoteAddr(), 30);
        String hash = tokenHash(body.token());
        Boolean changed = transactions.execute(status -> {
            var customer = database.query("""
                    SELECT customer_id FROM password_reset WHERE token_hash = ?
                    """, (row, index) -> row.getLong(1), hash).stream().findFirst();
            if (customer.isEmpty()) return false;

            long id = customer.get();
            database.queryForObject("SELECT id FROM customer_account WHERE id = ? FOR UPDATE", Long.class, id);
            int consumed = database.update("""
                    DELETE FROM password_reset WHERE customer_id = ? AND token_hash = ? AND expires_at > ?
                    """, id, hash, OffsetDateTime.now());
            if (consumed == 0) return false;

            database.update("""
                    UPDATE customer_account SET password_hash = ?, session_version = session_version + 1 WHERE id = ?
                    """, passwords.encode(body.password()), id);
            return true;
        });
        if (!Boolean.TRUE.equals(changed)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This reset link is invalid or expired. Request a new link.");
        }
    }

    private void issueAndSend(String email) {
        var transport = mail.getIfAvailable();
        if (transport == null || sender.isBlank() || origin == null) {
            log.atError().addKeyValue("event", "password_reset_mail_unconfigured").log("Password reset mail configuration is incomplete");
            return;
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Boolean issued = transactions.execute(status -> {
            var customer = database.query("""
                    SELECT id FROM customer_account WHERE email = ? AND password_hash IS NOT NULL FOR UPDATE
                    """, (row, index) -> row.getLong(1), email).stream().findFirst();
            if (customer.isEmpty()) return false;
            database.update("DELETE FROM password_reset WHERE customer_id = ?", customer.get());
            database.update("INSERT INTO password_reset (customer_id, token_hash, expires_at) VALUES (?, ?, ?)",
                    customer.get(), tokenHash(token), OffsetDateTime.now().plusMinutes(20));
            return true;
        });
        if (!Boolean.TRUE.equals(issued)) {
            log.atDebug().addKeyValue("event", "password_reset_not_eligible").log("No password reset was issued");
            return;
        }

        var message = new SimpleMailMessage();
        message.setFrom(sender);
        message.setTo(email);
        message.setSubject("Reset your Slice House password");
        message.setText("Open this link to reset your Slice House password. It expires in 20 minutes.\n\n"
                + origin.resolve("/#reset-password=" + token)
                + "\n\nIf you did not request a password reset, you can ignore this email.");
        try {
            transport.send(message);
            log.atInfo().addKeyValue("event", "password_reset_mail_submitted").log("Password reset email submitted to the mail provider");
        } catch (MailException exception) {
            log.atError().addKeyValue("event", "password_reset_mail_failed")
                    .addKeyValue("exception.type", exception.getClass().getName()).log("Password reset email delivery failed");
        }
    }

    private static URI publicOrigin(String value) {
        URI uri = URI.create(value);
        boolean localHttp = "http".equals(uri.getScheme())
                && ("localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost()));
        if ((!localHttp && !"https".equals(uri.getScheme())) || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null
                || (!uri.getPath().isEmpty() && !"/".equals(uri.getPath()))) {
            throw new IllegalArgumentException("SLICEHOUSE_PUBLIC_ORIGIN must be the storefront origin.");
        }
        return uri;
    }

    private static String tokenHash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> error(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).body(Map.of("message", exception.getReason()));
    }

    record Forgot(@NotBlank @Email @Size(max = 254) String email) {}
    record Reset(@NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{43}") String token,
                 @NotBlank @Size(min = 15, max = 128) String password) {}
}
