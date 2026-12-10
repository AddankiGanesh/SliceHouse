package com.slicehouse;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class AuthRateLimits {
    private final Cache<String, AtomicInteger> attempts = Caffeine.newBuilder()
            .maximumSize(20_000).expireAfterWrite(Duration.ofMinutes(15)).build();

    void check(String operation, String key, int limit) {
        var counter = attempts.get(operation + ":" + key, ignored -> new AtomicInteger());
        if (counter.incrementAndGet() > limit) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many attempts. Try again in 15 minutes.");
        }
    }

    void clear(String operation, String key) {
        attempts.invalidate(operation + ":" + key);
    }
}
