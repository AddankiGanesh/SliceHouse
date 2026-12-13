package com.slicehouse;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.security.PublicKey;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.stereotype.Component;

@Component
class CustomerSessions {
    static final String PENDING_REGISTRATION = "pendingRegistration";
    private static final String ACCOUNT_ID = "sliceHouseAccountId";
    private static final String PRIMARY_AUTH_AT = "sliceHousePrimaryAuth";
    static final String EXPIRES_AT = "sliceHouseSessionExpires";
    private final HttpSessionSecurityContextRepository sessions;
    private final HttpSessionCsrfTokenRepository csrf;
    private final JdbcTemplate database;
    private final Duration maximumAge;

    CustomerSessions(HttpSessionSecurityContextRepository sessions, HttpSessionCsrfTokenRepository csrf,
                     JdbcTemplate database, @Value("${slicehouse.session.maximum-age:8h}") Duration maximumAge) {
        this.sessions = sessions;
        this.csrf = csrf;
        this.database = database;
        this.maximumAge = maximumAge;
    }

    void start(Authentication user, HttpServletRequest request, HttpServletResponse response) {
        save(user, request, response);
    }

    void start(Authentication user, HttpServletRequest request, HttpServletResponse response, PublicKey key) {
        var session = request.getSession();
        session.setAttribute(EXPIRES_AT, Instant.now().plus(maximumAge));
        session.setAttribute(CheckoutDevice.SESSION_KEY, key);
        save(user, request, response);
    }

    private void save(Authentication user, HttpServletRequest request, HttpServletResponse response) {
        Principal principal;
        if (user.getPrincipal() instanceof Principal passwordUser) {
            principal = passwordUser;
        } else {
            long version = sessionVersion(user.getName()).orElseThrow();
            principal = new Principal(user.getName(), "", version);
        }
        var session = request.getSession();
        session.removeAttribute(PENDING_REGISTRATION);
        session.removeAttribute(GoogleFlow.INTENT);
        session.removeAttribute(TwoFactorFlow.LOGIN);
        session.removeAttribute(TwoFactorFlow.SETUP);
        session.setAttribute(PRIMARY_AUTH_AT, Instant.now());
        session.setAttribute(ACCOUNT_ID, accountId(principal.getUsername()).orElseThrow());
        request.changeSessionId();
        csrf.saveToken(null, request, response);
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                new Principal(principal.getUsername(), "", principal.version), null, principal.getAuthorities()));
        SecurityContextHolder.setContext(context);
        sessions.saveContext(context, request, response);
    }

    Authentication identity(String email, long version) {
        var principal = new Principal(email, "", version);
        return UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.getAuthorities());
    }

    boolean isRecentlyAuthenticated(Authentication user, HttpServletRequest request) {
        var session = request.getSession(false);
        return isActive(user, request) && session != null && session.getAttribute(PRIMARY_AUTH_AT) instanceof Instant authenticated
                && Instant.now().isBefore(authenticated.plusSeconds(300));
    }

    boolean isActive(Authentication user, HttpServletRequest request) {
        return user != null && user.getPrincipal() instanceof Principal principal && matchesSession(principal, request);
    }

    boolean isCurrent(Authentication user) {
        return user != null && user.getPrincipal() instanceof Principal principal
                && sessionVersion(principal.getUsername()).filter(version -> version == principal.version).isPresent();
    }

    OncePerRequestFilter revokeInvalidSessions() {
        var logout = new SecurityContextLogoutHandler();
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                    throws ServletException, IOException {
                Authentication user = SecurityContextHolder.getContext().getAuthentication();
                if (user != null && user.getPrincipal() instanceof Principal principal && !matchesSession(principal, request)) {
                    logout.logout(request, response, user);
                }
                chain.doFilter(request, response);
            }
        };
    }

    private boolean matchesSession(Principal principal, HttpServletRequest request) {
        var session = request.getSession(false);
        return session != null && session.getAttribute(ACCOUNT_ID) instanceof Long id
                && session.getAttribute(EXPIRES_AT) instanceof Instant expires && Instant.now().isBefore(expires)
                && database.query("SELECT id, session_version FROM customer_account WHERE email = ?",
                        (row, index) -> Objects.equals(id, row.getLong(1))
                                && principal.version == row.getLong(2), principal.getUsername())
                        .stream().anyMatch(Boolean.TRUE::equals);
    }

    private Optional<Long> accountId(String email) {
        return database.query("SELECT id FROM customer_account WHERE email = ?",
                (row, index) -> row.getLong(1), email).stream().findFirst();
    }

    private Optional<Long> sessionVersion(String email) {
        return database.query("SELECT session_version FROM customer_account WHERE email = ?",
                (row, index) -> row.getLong(1), email).stream().findFirst();
    }

    static final class Principal extends User {
        private static final long serialVersionUID = 1L;
        private final long version;

        long version() { return version; }

        Principal(String email, String password, long version) {
            super(email, password, AuthorityUtils.createAuthorityList("ROLE_CUSTOMER"));
            this.version = version;
        }
    }
}
