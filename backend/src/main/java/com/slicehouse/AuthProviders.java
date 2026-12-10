package com.slicehouse;

import java.util.Map;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class AuthProviders {
    private final ObjectProvider<GoogleFlow> google;
    private final AuthenticatorCodes codes;

    AuthProviders(ObjectProvider<GoogleFlow> google, AuthenticatorCodes codes) {
        this.google = google;
        this.codes = codes;
    }

    @GetMapping("/api/auth/providers")
    Map<String, Boolean> providers() {
        return Map.of("google", google.getIfAvailable() != null, "mfa", codes.available());
    }
}
