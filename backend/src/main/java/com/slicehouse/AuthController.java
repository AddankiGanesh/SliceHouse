package com.slicehouse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
class AuthController {
    private static final String REGISTRATION = CustomerSessions.PENDING_REGISTRATION;
    private static final int MAX_CODE_ATTEMPTS = 5;
    private final SecureRandom random = new SecureRandom();
    private final JdbcTemplate database;
    private final PasswordEncoder passwords;
    private final AuthRateLimits limits;
    private final AuthenticationManager authentication;
    private final CustomerSessions sessions;
    private final TwoFactorFlow twoFactor;
    private final CustomerBirthdays birthdays;
    private final ObjectProvider<JavaMailSender> mail;
    private final String sender;

    AuthController(JdbcTemplate database, PasswordEncoder passwords, AuthRateLimits limits,
                   AuthenticationManager authentication, CustomerSessions sessions, TwoFactorFlow twoFactor,
                   CustomerBirthdays birthdays, ObjectProvider<JavaMailSender> mail,
                   @Value("${slicehouse.mail.from:}") String sender) {
        this.database = database;
        this.passwords = passwords;
        this.limits = limits;
        this.authentication = authentication;
        this.sessions = sessions;
        this.twoFactor = twoFactor;
        this.birthdays = birthdays;
        this.mail = mail;
        this.sender = sender;
    }

    @GetMapping("/csrf")
    CsrfToken csrf(CsrfToken token) {
        return token;
    }

    @GetMapping("/me")
    Account me(Authentication user) {
        return findAccount(user.getName()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    @PostMapping("/profile")
    @Transactional
    Object updateProfile(Authentication user, @Valid @RequestBody ProfileUpdate update, HttpServletRequest request) {
        String email = normalize(update.email());
        String phone = normalizePhone(update.phone(), false);
        if (!email.equals(user.getName())) {
            if (!sessions.isRecentlyAuthenticated(user, request)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Sign out and sign back in before changing your email.");
            }
            limits.check("change-email", user.getName(), 5);
            limits.check("change-email-target", email, 5);
            if (findAccount(email).isPresent()) throw emailUnavailable();
            JavaMailSender transport = mail.getIfAvailable();
            if (transport == null || sender.isBlank()) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Verification email is unavailable.");
            }
            String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
            var message = new SimpleMailMessage();
            message.setFrom(sender);
            message.setTo(email);
            message.setSubject("Confirm your new Slice House email");
            message.setText("Your verification code is " + code + ". It expires in 10 minutes.");
            var session = request.getSession();
            synchronized (session) {
                session.removeAttribute("profileEmailChange");
                try {
                    transport.send(message);
                } catch (MailException exception) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not send a verification email.");
                }
                session.setAttribute("profileEmailChange", new EmailChange(user.getName(), email,
                        update.name().strip(), phone, update.birthDate(), passwords.encode(code), Instant.now().plusSeconds(600)));
            }
            return Map.of("verificationRequired", true);
        }
        request.getSession().removeAttribute("profileEmailChange");
        database.update("UPDATE customer_account SET display_name = ?, phone = ? WHERE email = ?",
                update.name().strip(), phone, user.getName());
        birthdays.save(user.getName(), update.birthDate());
        return me(user);
    }

    @PostMapping("/profile/verify-email")
    @Transactional
    Account verifyProfileEmail(Authentication user, @Valid @RequestBody Verification body,
                               HttpServletRequest request, HttpServletResponse response) {
        var session = request.getSession();
        synchronized (session) {
            if (!(session.getAttribute("profileEmailChange") instanceof EmailChange change)
                    || !change.oldEmail.equals(user.getName()) || !Instant.now().isBefore(change.expires)
                    || change.attempts >= MAX_CODE_ATTEMPTS || !sessions.isCurrent(user)) throw invalidCode();
            change.attempts++;
            if (!passwords.matches(body.code(), change.codeHash)) throw invalidCode();
            session.removeAttribute("profileEmailChange");
            long version = ((CustomerSessions.Principal) user.getPrincipal()).version();
            try {
                if (database.update("""
                        UPDATE customer_account SET email = ?, display_name = ?, phone = ?, session_version = session_version + 1
                        WHERE email = ? AND session_version = ?
                        """, change.email, change.name, change.phone, change.oldEmail, version) != 1) throw invalidCode();
            } catch (DuplicateKeyException exception) {
                throw emailUnavailable();
            }
            birthdays.save(change.email, change.birthDate);
            var account = findAccount(change.email).orElseThrow();
            database.update("DELETE FROM password_reset WHERE customer_id = ?", Long.parseLong(account.id()));
            sessions.start(sessions.identity(change.email, version + 1), request, response);
            return account;
        }
    }

    private static ResponseStatusException emailUnavailable() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "This email address is already in use.");
    }

    private static final class EmailChange {
        final String oldEmail, email, name, phone, codeHash;
        final LocalDate birthDate;
        final Instant expires;
        int attempts;
        EmailChange(String oldEmail, String email, String name, String phone, LocalDate birthDate, String codeHash, Instant expires) {
            this.oldEmail = oldEmail;
            this.email = email;
            this.name = name;
            this.phone = phone;
            this.birthDate = birthDate;
            this.codeHash = codeHash;
            this.expires = expires;
        }
    }

    @PostMapping("/login")
    Object login(@Valid @RequestBody Login body, HttpServletRequest request, HttpServletResponse response) {
        String email = normalize(body.email());
        limits.check("login-ip", request.getRemoteAddr(), 30);
        limits.check("login-email", email, 10);
        Authentication user;
        try {
            user = authentication.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(email, body.password()));
        } catch (AuthenticationException exception) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "The email or password is incorrect.");
        }
        Account account = me(user);
        limits.clear("login-email", email);
        return twoFactor.startLogin(user, request, response, CheckoutDevice.loginKey(request))
                ? Map.of("mfaRequired", true) : account;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void register(@Valid @RequestBody Registration body, HttpServletRequest request) {
        String phone = normalizePhone(body.phone(), true);
        String email = normalize(body.email());
        limits.check("register-ip", request.getRemoteAddr(), 15);
        limits.check("register-email", email, 3);
        JavaMailSender transport = mail.getIfAvailable();
        if (transport == null || sender.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Verification email is unavailable.");
        }

        HttpSession session = request.getSession();
        synchronized (session) {
            session.removeAttribute(REGISTRATION);
            if (findAccount(email).isPresent()) return;

            String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
            var pending = new PendingRegistration(email, body.name().strip(), phone, passwords.encode(body.password()),
                    passwords.encode(code), Instant.now().plusSeconds(600));
            var message = new SimpleMailMessage();
            message.setFrom(sender);
            message.setTo(email);
            message.setSubject("Verify your Slice House account");
            message.setText("Your Slice House verification code is " + code + ". It expires in 10 minutes.");
            try {
                transport.send(message);
            } catch (MailException exception) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not send a verification email. Try again shortly.");
            }
            session.setAttribute(REGISTRATION, pending);
        }
    }

    @PostMapping("/verify")
    Account verify(@Valid @RequestBody Verification body, HttpServletRequest request, HttpServletResponse response) {
        limits.check("verify-ip", request.getRemoteAddr(), 30);
        var checkoutKey = CheckoutDevice.loginKey(request);
        HttpSession session = request.getSession();
        synchronized (session) {
            if (!(session.getAttribute(REGISTRATION) instanceof PendingRegistration pending)
                    || !Instant.now().isBefore(pending.expiresAt) || pending.attempts >= MAX_CODE_ATTEMPTS) {
                session.removeAttribute(REGISTRATION);
                throw invalidCode();
            }
            pending.attempts++;
            if (!passwords.matches(body.code(), pending.codeHash)) {
                if (pending.attempts == MAX_CODE_ATTEMPTS) session.removeAttribute(REGISTRATION);
                throw invalidCode();
            }
            session.removeAttribute(REGISTRATION);
            try {
                database.update("INSERT INTO customer_account (email, display_name, phone, password_hash) VALUES (?, ?, ?, ?)",
                        pending.email, pending.name, pending.phone, pending.passwordHash);
            } catch (DuplicateKeyException exception) {
                throw invalidCode();
            }
            Account account = findAccount(pending.email).orElseThrow();
            var user = UsernamePasswordAuthenticationToken.authenticated(pending.email, null,
                    AuthorityUtils.createAuthorityList("ROLE_CUSTOMER"));
            sessions.start(user, request, response, checkoutKey);
            return account;
        }
    }

    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String, String>> error(ResponseStatusException exception) {
        return org.springframework.http.ResponseEntity.status(exception.getStatusCode())
                .body(Map.of("message", exception.getReason() == null ? "Please sign in again." : exception.getReason()));
    }

    private Optional<Account> findAccount(String email) {
        return database.query("""
                SELECT account.id, account.display_name, account.email, identity_link.subject IS NOT NULL AS google_linked,
                       EXISTS(SELECT 1 FROM customer_mfa factor WHERE factor.customer_id = account.id) AS mfa_enabled,
                       account.phone, account.birthday_md, account.birth_date
                FROM customer_account account LEFT JOIN google_identity identity_link ON identity_link.customer_id = account.id
                WHERE account.email = ?
                """, (row, index) -> new Account(row.getString(1), row.getString(2), row.getString(3), row.getBoolean(4), row.getBoolean(5),
                        row.getString(6), row.getObject(7, Integer.class), row.getObject(8, LocalDate.class)), email)
                .stream().findFirst();
    }

    private static String normalize(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private static String normalizePhone(String input, boolean required) {
        if (!required && input.isBlank()) return "";
        String phone = input.replaceAll("[ ().-]", "");
        if (!phone.matches("[+]?[0-9]{10,15}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, required
                    ? "Enter a mobile number with 10 to 15 digits."
                    : "Enter a mobile number with 10 to 15 digits, or leave it blank.");
        }
        return phone;
    }

    private static ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "That code is invalid or expired. Check your email or request a new code.");
    }

    record Account(String id, String name, String email, boolean googleLinked, boolean mfaEnabled, String phone, Integer birthdayMd, LocalDate birthDate) {}
    record ProfileUpdate(@NotBlank @Size(max = 100) String name,
                         @NotBlank @Email @Size(max = 254) String email,
                         @jakarta.validation.constraints.NotNull @Size(max = 32) String phone, LocalDate birthDate) {}
    record Login(@NotBlank @Email @Size(max = 254) String email,
                 @NotBlank @Size(max = 128) String password) {}
    record Registration(@NotBlank @Size(max = 100) String name,
                        @NotBlank @Email @Size(max = 254) String email,
                        @NotBlank @Size(max = 32) String phone,
                        @NotBlank @Size(min = 15, max = 128) String password) {}
    record Verification(@NotBlank @Pattern(regexp = "[0-9]{6}") String code) {}

    private static final class PendingRegistration {
        final String email;
        final String name;
        final String phone;
        final String passwordHash;
        final String codeHash;
        final Instant expiresAt;
        int attempts;

        PendingRegistration(String email, String name, String phone, String passwordHash, String codeHash, Instant expiresAt) {
            this.email = email;
            this.name = name;
            this.phone = phone;
            this.passwordHash = passwordHash;
            this.codeHash = codeHash;
            this.expiresAt = expiresAt;
        }
    }
}
