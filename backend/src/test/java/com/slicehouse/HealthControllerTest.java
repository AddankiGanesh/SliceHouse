package com.slicehouse;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class HealthControllerTest {
    @Test
    void announcesScheduledMaintenanceAndKeepsLivenessAvailableDuringThePause() {
        var database = mock(JdbcTemplate.class);
        when(database.queryForObject("SELECT 1", Integer.class)).thenReturn(1);
        Instant startsAt = Instant.now().plusSeconds(3600);
        Instant resumesAt = startsAt.plusSeconds(3600);
        var scheduled = new HealthController(database, true, startsAt.toString(), resumesAt.toString());
        assertFalse(scheduled.checkoutPaused());
        assertEquals(startsAt, scheduled.status().getBody().startsAt());

        var paused = new HealthController(database, true, "", resumesAt.toString());
        assertTrue(paused.checkoutPaused());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, paused.status().getStatusCode());
        assertEquals(resumesAt, paused.status().getBody().resumesAt());
        assertEquals(HttpStatus.OK, paused.health().getStatusCode());
    }

    @Test
    void reportsDatabaseFailureWithoutExposingItsDetails() {
        var database = mock(JdbcTemplate.class);
        when(database.queryForObject("SELECT 1", Integer.class)).thenThrow(new DataAccessResourceFailureException("private details"));
        var health = new HealthController(database, false, "", "");
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, health.status().getStatusCode());
        assertEquals(new HealthController.StoreStatus("unavailable", null, null), health.status().getBody());
    }
}
