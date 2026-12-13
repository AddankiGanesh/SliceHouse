package com.slicehouse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.security.PublicKey;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@Profile("google")
@RestController
class GoogleFlow {
    static final String INTENT = "sliceHouseGoogleIntent";
    static final String AUTHORIZE = "/api/auth/google/authorize";
    static final String CALLBACK = "/api/auth/google/callback";
    private final GoogleAccounts accounts;
    private final AuthenticationManager authentication;
    private final AuthRateLimits limits;
    private final CustomerSessions sessions;
    private final TwoFactorFlow twoFactor;
    private final HttpSessionSecurityContextRepository contexts;

    GoogleFlow(GoogleAccounts accounts, AuthenticationManager authentication, AuthRateLimits limits,
               CustomerSessions sessions, TwoFactorFlow twoFactor, HttpSessionSecurityContextRepository contexts) {
        this.accounts = accounts;
        this.authentication = authentication;
        this.limits = limits;
        this.sessions = sessions;
        this.twoFactor = twoFactor;
        this.contexts = contexts;
    }

    @PostMapping("/api/auth/google/start")
    Map<String, String> start(@Valid @RequestBody Start body, Authentication current, HttpServletRequest request) {
        limits.check("google-start", request.getRemoteAddr(), 40);
        String linkingAccount = null;
        if (body.link()) {
            if (current == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in to link Google.");
            if (body.password() == null || body.password().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter your Slice House password.");
            }
            linkingAccount = current.getName();
            limits.check("login-ip", request.getRemoteAddr(), 30);
            limits.check("login-email", linkingAccount, 10);
            try {
                authentication.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(linkingAccount, body.password()));
            } catch (AuthenticationException exception) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Your Slice House password is incorrect.");
            }
            limits.clear("login-email", linkingAccount);
        } else if (current != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You are already signed in. Link Google from your profile.");
        }
        var target = body.link() ? Destination.PROFILE : body.destination();
        var checkoutKey = body.link() ? null : CheckoutDevice.loginKey(request);
        request.getSession().setAttribute(INTENT, new Intent(target, linkingAccount, Instant.now().plusSeconds(300), checkoutKey));
        return Map.of("url", AUTHORIZE + "/google");
    }

    void success(HttpServletRequest request, HttpServletResponse response, Authentication provider) throws IOException {
        Intent intent = GoogleSecurity.callbackIntent(request);
        if (intent == null || !(provider.getPrincipal() instanceof OidcUser google)
                || google.getIdToken().getIssuer() == null
                || !"https://accounts.google.com".equals(google.getIdToken().getIssuer().toString())) {
            redirect(response, intent, "failed");
            return;
        }

        var current = contexts.loadDeferredContext(request).get().getAuthentication();
        String expected = intent.linkingAccount();
        if (expected == null ? current != null : !sessions.isActive(current, request) || !expected.equals(current.getName())) {
            redirect(response, intent, "failed");
            return;
        }

        try {
            String email = accounts.resolve(google, expected);
            var local = UsernamePasswordAuthenticationToken.authenticated(email, null,
                    AuthorityUtils.createAuthorityList("ROLE_CUSTOMER"));
            if (expected == null) {
                boolean challenged = twoFactor.startLogin(local, request, response, intent.checkoutKey());
                redirect(response, intent, challenged ? "mfa-required" : "success");
            } else {
                sessions.start(local, request, response);
                redirect(response, intent, "linked");
            }
        } catch (GoogleAccounts.Problem problem) {
            redirect(response, intent, problem.status);
        } catch (TwoFactorService.MfaProblem problem) {
            redirect(response, intent, "failed");
        }
    }

    void failure(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception) throws IOException {
        redirect(response, GoogleSecurity.callbackIntent(request), "failed");
    }

    static Intent intent(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null && session.getAttribute(INTENT) instanceof Intent pending
                && pending.isActive()) return pending;
        return null;
    }

    static Intent consume(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null) return null;
        synchronized (session) {
            Intent pending = intent(request);
            session.removeAttribute(INTENT);
            return pending;
        }
    }

    private static void redirect(HttpServletResponse response, Intent intent, String result) throws IOException {
        Destination target = intent == null ? Destination.PROFILE : intent.destination();
        response.setStatus(HttpStatus.SEE_OTHER.value());
        response.setHeader("Location", "/?google=" + result + "&return=" + target.name().toLowerCase(Locale.ROOT));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> error(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).body(Map.of("message", exception.getReason()));
    }

    record Start(@NotNull Destination destination, boolean link, @Size(max = 128) String password) {}
    record Intent(Destination destination, String linkingAccount, Instant expiresAt, PublicKey checkoutKey) {
        boolean isActive() { return Instant.now().isBefore(expiresAt); }
    }
    enum Destination { PROFILE, CHECKOUT }
}
