package com.slicehouse;

import java.util.Map;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class HealthController {
    static final String STATUS_PATH = "/api/service-status";
    private final JdbcTemplate database;
    private final boolean maintenance;
    private final Instant startsAt;
    private final Instant resumesAt;

    HealthController(JdbcTemplate database, @Value("${slicehouse.maintenance.enabled:false}") boolean maintenance,
                     @Value("${slicehouse.maintenance.starts-at:}") String startsAt,
                     @Value("${slicehouse.maintenance.resumes-at:}") String resumesAt) {
        this.database = database;
        this.maintenance = maintenance;
        this.startsAt = startsAt.isBlank() ? null : Instant.parse(startsAt);
        this.resumesAt = resumesAt.isBlank() ? null : Instant.parse(resumesAt);
    }

    @GetMapping("/health")
    ResponseEntity<Map<String, String>> health() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("status", "up"));
    }

    @GetMapping(STATUS_PATH)
    ResponseEntity<StoreStatus> status() {
        if (checkoutPaused()) return status(HttpStatus.SERVICE_UNAVAILABLE, new StoreStatus("maintenance", startsAt, resumesAt));
        try {
            database.queryForObject("SELECT 1", Integer.class);
            return status(HttpStatus.OK, new StoreStatus("ready", maintenance ? startsAt : null, maintenance ? resumesAt : null));
        } catch (DataAccessException failure) {
            return status(HttpStatus.SERVICE_UNAVAILABLE, new StoreStatus("unavailable", null, null));
        }
    }

    boolean checkoutPaused() { return maintenance && (startsAt == null || !startsAt.isAfter(Instant.now())); }

    private ResponseEntity<StoreStatus> status(HttpStatus status, StoreStatus body) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(body);
    }

    record StoreStatus(String state, Instant startsAt, Instant resumesAt) {}
}
