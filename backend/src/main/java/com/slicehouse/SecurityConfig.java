package com.slicehouse;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;

@Configuration
class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    }

    @Bean
    UserDetailsService users(JdbcTemplate database) {
        return email -> database.query("SELECT password_hash, session_version FROM customer_account WHERE email = ? AND password_hash IS NOT NULL",
                (row, index) -> new CustomerSessions.Principal(email, row.getString(1), row.getLong(2)), email)
                .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));
    }

    @Bean
    AuthenticationManager authenticationManager(UserDetailsService users, PasswordEncoder passwords) {
        var provider = new DaoAuthenticationProvider(users);
        provider.setPasswordEncoder(passwords);
        return new ProviderManager(provider);
    }

    @Bean
    HttpSessionSecurityContextRepository sessions() {
        return new HttpSessionSecurityContextRepository();
    }

    @Bean
    HttpSessionCsrfTokenRepository csrfTokens() {
        return new HttpSessionCsrfTokenRepository();
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, HttpSessionSecurityContextRepository sessions,
                                 HttpSessionCsrfTokenRepository csrfTokens, CustomerSessions customers) throws Exception {
        var paymentWebhook = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, RazorpayWebhook.PATH);
        var diagnostics = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, BrowserEvents.PATH);
        return http.securityContext(context -> context.securityContextRepository(sessions))
                .csrf(csrf -> csrf.csrfTokenRepository(csrfTokens).ignoringRequestMatchers(paymentWebhook, diagnostics))
                .requestCache(cache -> cache.disable())
                .addFilterBefore(customers.revokeInvalidSessions(), CsrfFilter.class)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(paymentWebhook, diagnostics).permitAll()
                        .requestMatchers(HttpMethod.GET, "/", "/index.html", "/health", HealthController.STATUS_PATH, "/assets/**", "/images/**",
                                "/google-logo.svg").permitAll()
                        .requestMatchers("/api/auth/csrf", "/api/auth/login", "/api/auth/register",
                                "/api/auth/verify", "/api/auth/providers", "/api/auth/google/start",
                                "/api/auth/password/forgot", "/api/auth/password/reset", "/api/auth/mfa/status",
                                "/api/auth/mfa/verify", "/api/auth/mfa/cancel", "/error").permitAll()
                        .requestMatchers("/api/orders", "/api/orders/**", "/api/addresses").hasRole("CUSTOMER")
                        .anyRequest().authenticated())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(
                        (request, response, exception) -> response.setStatus(HttpServletResponse.SC_UNAUTHORIZED)))
                .logout(logout -> logout.logoutUrl("/api/auth/logout").deleteCookies("SLICEHOUSE_SESSION")
                        .logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)))
                .build();
    }
}
