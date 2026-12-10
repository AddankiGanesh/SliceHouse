package com.slicehouse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.AuthorizationRequestRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.HttpSessionOAuth2AuthorizationRequestRepository;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestCustomizers;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;

@Configuration
@Profile("google")
class GoogleSecurity {
    private static final String CALLBACK_INTENT = GoogleSecurity.class.getName() + ".intent";

    @Bean
    @Order(1)
    SecurityFilterChain googleLoginChain(HttpSecurity http, ClientRegistrationRepository registrations, GoogleFlow flow)
            throws Exception {
        // The provider principal is request-scoped. Only a mapped Slice House principal enters the session.
        return http.securityMatcher(GoogleFlow.AUTHORIZE + "/google", GoogleFlow.CALLBACK)
                .securityContext(context -> context.securityContextRepository(new RequestAttributeSecurityContextRepository()))
                .requestCache(cache -> cache.disable())
                .authorizeHttpRequests(rules -> rules.anyRequest().permitAll())
                .oauth2Login(login -> login
                        .authorizedClientRepository(new SignInOnlyClients())
                        .authorizationEndpoint(endpoint -> endpoint
                                .authorizationRequestResolver(authorizationRequests(registrations))
                                .authorizationRequestRepository(new LoginRequests()))
                        .redirectionEndpoint(endpoint -> endpoint.baseUri(GoogleFlow.CALLBACK))
                        .successHandler(flow::success)
                        .failureHandler(flow::failure))
                .build();
    }

    private OAuth2AuthorizationRequestResolver authorizationRequests(ClientRegistrationRepository registrations) {
        var delegate = new DefaultOAuth2AuthorizationRequestResolver(registrations, GoogleFlow.AUTHORIZE);
        delegate.setAuthorizationRequestCustomizer(OAuth2AuthorizationRequestCustomizers.withPkce());
        return new OAuth2AuthorizationRequestResolver() {
            @Override
            public OAuth2AuthorizationRequest resolve(HttpServletRequest request) {
                return attachIntent(request, delegate.resolve(request));
            }

            @Override
            public OAuth2AuthorizationRequest resolve(HttpServletRequest request, String registrationId) {
                return attachIntent(request, delegate.resolve(request, registrationId));
            }

            private OAuth2AuthorizationRequest attachIntent(HttpServletRequest request, OAuth2AuthorizationRequest authorization) {
                if (authorization == null) return null;
                var intent = GoogleFlow.consume(request);
                if (intent == null) return null;
                return OAuth2AuthorizationRequest.from(authorization)
                        .attributes(attributes -> attributes.put(CALLBACK_INTENT, intent)).build();
            }
        };
    }

    static GoogleFlow.Intent callbackIntent(HttpServletRequest request) {
        return request.getAttribute(CALLBACK_INTENT) instanceof GoogleFlow.Intent intent && intent.isActive()
                ? intent : null;
    }

    private static final class LoginRequests implements AuthorizationRequestRepository<OAuth2AuthorizationRequest> {
        private final HttpSessionOAuth2AuthorizationRequestRepository delegate =
                new HttpSessionOAuth2AuthorizationRequestRepository();

        @Override
        public OAuth2AuthorizationRequest loadAuthorizationRequest(HttpServletRequest request) {
            return delegate.loadAuthorizationRequest(request);
        }

        @Override
        public void saveAuthorizationRequest(OAuth2AuthorizationRequest authorization, HttpServletRequest request,
                                             HttpServletResponse response) {
            delegate.saveAuthorizationRequest(authorization, request, response);
        }

        @Override
        public OAuth2AuthorizationRequest removeAuthorizationRequest(HttpServletRequest request, HttpServletResponse response) {
            OAuth2AuthorizationRequest authorization = delegate.removeAuthorizationRequest(request, response);
            if (authorization != null) request.setAttribute(CALLBACK_INTENT, authorization.getAttribute(CALLBACK_INTENT));
            return authorization;
        }
    }

    private static final class SignInOnlyClients implements OAuth2AuthorizedClientRepository {
        @Override
        public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(
                String registration, Authentication user, HttpServletRequest request) { return null; }

        @Override
        public void saveAuthorizedClient(OAuth2AuthorizedClient client, Authentication user,
                                         HttpServletRequest request, HttpServletResponse response) {}

        @Override
        public void removeAuthorizedClient(String registration, Authentication user,
                                           HttpServletRequest request, HttpServletResponse response) {}
    }
}
