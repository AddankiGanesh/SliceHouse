package com.slicehouse;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class CheckoutDevice {
    static final String PUBLIC_KEY_HEADER = "X-Checkout-Device-Key";
    static final String SESSION_KEY = CheckoutDevice.class.getName() + ".key";
    private final Cache<UUID, Challenge> challenges = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofMinutes(2)).maximumSize(20_000).build();
    private final AuthRateLimits limits;
    private final String origin;

    CheckoutDevice(AuthRateLimits limits, @Value("${slicehouse.public-origin:}") String origin) {
        this.limits = limits;
        this.origin = origin.strip().replaceFirst("/$", "");
    }

    static PublicKey loginKey(HttpServletRequest request) {
        String encoded = request.getHeader(PUBLIC_KEY_HEADER);
        if (encoded == null) return null;
        if (encoded.length() <= 160) {
            try {
                var key = KeyFactory.getInstance("EC").generatePublic(
                        new X509EncodedKeySpec(Base64.getDecoder().decode(encoded)));
                if (key instanceof ECPublicKey ec && ec.getParams().getCurve().getField().getFieldSize() == 256) {
                    return key;
                }
            } catch (GeneralSecurityException | IllegalArgumentException ignored) {
                // Invalid keys cannot be bound to a sign-in.
            }
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not register this browser for checkout.");
    }

    UUID issue(HttpServletRequest request, String customer, UUID orderKey, String checkoutHash) {
        checkOrigin(request);
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute(SESSION_KEY) instanceof PublicKey)) throw unavailable();
        limits.check("checkout-device", customer, 60);
        UUID id = UUID.randomUUID();
        challenges.put(id, new Challenge(session.getId(), orderKey, checkoutHash));
        return id;
    }

    void verify(HttpServletRequest request, UUID orderKey, String checkoutHash, UUID id, String proof) {
        checkOrigin(request);
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute(SESSION_KEY) instanceof PublicKey key)) throw unavailable();
        if (id == null || proof == null || proof.length() != 88) throw invalidProof();
        var challenge = challenges.getIfPresent(id);
        if (!new Challenge(session.getId(), orderKey, checkoutHash).equals(challenge) || !matches(key, id, proof)
                || !challenges.asMap().remove(id, challenge)) throw invalidProof();
    }

    private void checkOrigin(HttpServletRequest request) {
        String source = request.getHeader("Origin");
        if (source != null && (!origin.isEmpty() && !origin.equals(source) || "null".equals(source))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Checkout must come from the Slice House storefront.");
        }
    }

    private boolean matches(PublicKey key, UUID id, String proof) {
        try {
            var verifier = Signature.getInstance("SHA256withECDSAinP1363Format");
            verifier.initVerify(key);
            verifier.update(("slicehouse-checkout:" + id).getBytes(StandardCharsets.UTF_8));
            return verifier.verify(Base64.getDecoder().decode(proof));
        } catch (GeneralSecurityException | IllegalArgumentException ignored) {
            return false;
        }
    }

    private ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "Allow site storage, then sign out and sign in again on this browser to verify checkout.");
    }

    private ResponseStatusException invalidProof() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "Could not verify this browser for checkout. Try again on your signed-in browser.");
    }

    private record Challenge(String sessionId, UUID orderKey, String checkoutHash) {}
}
