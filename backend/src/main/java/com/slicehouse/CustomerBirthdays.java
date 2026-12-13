package com.slicehouse;

import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class CustomerBirthdays {
    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private final JdbcTemplate database;

    CustomerBirthdays(JdbcTemplate database) {
        this.database = database;
    }

    void save(String email, LocalDate date) {
        if (date == null) return;
        if (date.getYear() < 1 || date.isAfter(LocalDate.now(INDIA))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid date of birth.");
        }
        int monthDay = date.getMonthValue() * 100 + date.getDayOfMonth();
        if (database.update("""
                UPDATE customer_account SET birthday_md = ?, birth_date = ?
                WHERE email = ? AND (birthday_md IS NULL OR birth_date = ?)
                """, monthDay, date, email, date) != 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Your birthday is already set.");
        }
    }
}
