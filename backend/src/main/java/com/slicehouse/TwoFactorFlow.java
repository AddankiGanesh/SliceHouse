package com.slicehouse;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;

@RestController
@RequestMapping("/api/auth/mfa")
class TwoFactorFlow {
    static final String LOGIN = "sliceHouseMfaLogin";
    static final String SETUP = "sliceHouseMfaSetup";
    private static final String TRUSTED = "SLICEHOUSE_TRUSTED_DEVICE";
    private final TwoFactorService mfa;
    private final AuthenticatorCodes codes;
    private final CustomerSessions sessions;
    private final boolean secureCookie;

    TwoFactorFlow(TwoFactorService mfa, AuthenticatorCodes codes, CustomerSessions sessions,
                  @Value("${server.servlet.session.cookie.secure:true}") boolean secureCookie) {
        this.mfa = mfa;
        this.codes = codes;
        this.sessions = sessions;
        this.secureCookie = secureCookie;
    }

    boolean startLogin(Authentication user, HttpServletRequest request, HttpServletResponse response, PublicKey checkoutKey) {
        var account = mfa.account(user.getName(), false);
        if (!mfa.enabled(account.id()) || mfa.trusted(account, trustedCookie(request))) {
            sessions.start(user, request, response, checkoutKey);
            return false;
        }

        if (user.getPrincipal() instanceof CustomerSessions.Principal passwordUser
                && passwordUser.version() != account.version()) throw expired();
        var current = request.getSession(false);
        if (current != null) current.invalidate();
        SecurityContextHolder.clearContext();
        request.getSession().setAttribute(LOGIN, new Pending(user.getName(), account.version(), Instant.now().plusSeconds(300), checkoutKey));
        return true;
    }

    @GetMapping("/status")
    Map<String, Boolean> status(HttpServletRequest request) {
        return Map.of("pending", pending(request) != null);
    }

    @PostMapping("/cancel")
    ResponseEntity<Void> cancel(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) session.removeAttribute(LOGIN);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/verify")
    ResponseEntity<Void> verify(@Valid @RequestBody Verify input, HttpServletRequest request, HttpServletResponse response) {
        var pending = pending(request);
        if (pending == null) throw expired();
        String trusted = mfa.finishLogin(pending.email(), pending.version(), input.code(), input.remember());
        var user = sessions.identity(pending.email(), pending.version());
        request.getSession().removeAttribute(LOGIN);
        sessions.start(user, request, response, pending.checkoutKey());
        if (trusted != null) {
            response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(TRUSTED, trusted)
                    .httpOnly(true).secure(secureCookie).sameSite("Lax").path("/")
                    .maxAge(Duration.ofDays(30)).build().toString());
        }
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/setup")
    Map<String, String> setup(Authentication current, HttpServletRequest request) {
        var customer = recentAccount(current, request);
        if (!codes.available()) throw TwoFactorService.unavailable();
        if (mfa.enabled(customer.id())) throw TwoFactorService.problem(HttpStatus.CONFLICT, "mfa_enabled", "An authenticator is already set up.");
        byte[] secret = codes.secret();
        request.getSession().setAttribute(SETUP, new Setup(current.getName(), customer.version(), secret, Instant.now().plusSeconds(300)));
        String text = AuthenticatorCodes.base32(secret);
        String label = URLEncoder.encode("Slice House:" + current.getName(), StandardCharsets.UTF_8).replace("+", "%20");
        return Map.of("secret", text, "uri", "otpauth://totp/" + label
                + "?secret=" + text + "&issuer=Slice%20House&algorithm=SHA1&digits=6&period=30");
    }

    @PostMapping("/enable")
    Map<String, List<String>> enable(Authentication current, @Valid @RequestBody Code input,
                                    HttpServletRequest request, HttpServletResponse response) {
        var customer = recentAccount(current, request);
        if (!(request.getSession().getAttribute(SETUP) instanceof Setup setup) || !setup.email().equals(current.getName())
                || setup.version() != customer.version() || !Instant.now().isBefore(setup.expires())) {
            throw TwoFactorService.setupExpired();
        }
        List<String> recovery = mfa.enable(current.getName(), customer.version(), setup.secret(), input.code());
        request.getSession().removeAttribute(SETUP);
        sessions.start(sessions.identity(current.getName(), customer.version() + 1), request, response);
        return Map.of("recoveryCodes", recovery);
    }

    @PostMapping("/disable")
    ResponseEntity<Void> disable(Authentication current, @Valid @RequestBody Code input,
                                 HttpServletRequest request, HttpServletResponse response) {
        var customer = recentAccount(current, request);
        mfa.disable(current.getName(), customer.version(), input.code());
        sessions.start(sessions.identity(current.getName(), customer.version() + 1), request, response);
        return ResponseEntity.noContent().build();
    }

    private TwoFactorService.Account recentAccount(Authentication current, HttpServletRequest request) {
        if (!sessions.isRecentlyAuthenticated(current, request)) {
            throw TwoFactorService.problem(HttpStatus.FORBIDDEN, "mfa_reauthenticate", "Sign out and sign in again before changing two-step verification.");
        }
        return mfa.account(current.getName(), false);
    }

    private static Pending pending(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null && session.getAttribute(LOGIN) instanceof Pending pending
                && Instant.now().isBefore(pending.expires())) return pending;
        return null;
    }

    private static String trustedCookie(HttpServletRequest request) {
        if (request.getCookies() == null) return null;
        return Arrays.stream(request.getCookies()).filter(cookie -> TRUSTED.equals(cookie.getName()))
                .map(Cookie::getValue).findFirst().orElse(null);
    }

    private static TwoFactorService.MfaProblem expired() {
        return TwoFactorService.problem(HttpStatus.UNAUTHORIZED, "mfa_expired", "This sign-in attempt expired. Please sign in again.");
    }

    record Verify(@NotBlank @Size(max = 40) String code, boolean remember) {}
    record Code(@NotBlank @Size(max = 40) String code) {}
    private record Pending(String email, long version, Instant expires, PublicKey checkoutKey) {}
    private record Setup(String email, long version, byte[] secret, Instant expires) {}
}

@RestControllerAdvice
class TwoFactorErrors {
    @ExceptionHandler(TwoFactorService.MfaProblem.class)
    ResponseEntity<Map<String, String>> error(TwoFactorService.MfaProblem exception) {
        return ResponseEntity.status(exception.status).body(Map.of("message", exception.getMessage(), "code", exception.code));
    }
}
