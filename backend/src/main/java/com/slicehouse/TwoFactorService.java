package com.slicehouse;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.stream.IntStream;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class TwoFactorService {
    private final JdbcTemplate database;
    private final AuthenticatorCodes codes;
    private final AuthRateLimits limits;

    TwoFactorService(JdbcTemplate database, AuthenticatorCodes codes, AuthRateLimits limits) {
        this.database = database;
        this.codes = codes;
        this.limits = limits;
    }

    Account account(String email, boolean lock) {
        return database.query("""
                SELECT id, session_version FROM customer_account WHERE email = ?
                """ + (lock ? " FOR UPDATE" : ""), (row, index) -> new Account(row.getLong(1), row.getLong(2)), email)
                .stream().findFirst().orElseThrow(() -> problem(HttpStatus.UNAUTHORIZED, "mfa_expired", "Please sign in again."));
    }

    boolean enabled(long customer) {
        return Boolean.TRUE.equals(database.queryForObject("SELECT EXISTS(SELECT 1 FROM customer_mfa WHERE customer_id = ?)",
                Boolean.class, customer));
    }

    boolean trusted(Account account, String token) {
        if (token == null || !token.matches("[A-Za-z0-9_-]{43}")) return false;
        return Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM customer_trusted_device
                WHERE token_hash = ? AND customer_id = ? AND session_version = ? AND expires_at > ?)
                """, Boolean.class, AuthenticatorCodes.hash(token), account.id, account.version, OffsetDateTime.now()));
    }

    @Transactional
    String finishLogin(String email, long version, String input, boolean remember) {
        var customer = account(email, true);
        if (version != customer.version || !verify(customer.id, input)) {
            throw problem(HttpStatus.UNAUTHORIZED, "mfa_expired", "Sign in again to complete two-step verification.");
        }
        if (!remember) return null;
        String token = codes.browserToken();
        var now = OffsetDateTime.now();
        database.update("DELETE FROM customer_trusted_device WHERE customer_id = ? AND expires_at <= ?", customer.id, now);
        database.update("""
                INSERT INTO customer_trusted_device (token_hash, customer_id, session_version, expires_at)
                VALUES (?, ?, ?, ?)
                """, AuthenticatorCodes.hash(token), customer.id, customer.version, now.plusDays(30));
        return token;
    }

    @Transactional
    List<String> enable(String email, long version, byte[] secret, String input) {
        var customer = account(email, true);
        if (version != customer.version || enabled(customer.id)) throw setupExpired();
        limits.check("mfa-setup", Long.toString(customer.id), 10);
        long matched = AuthenticatorCodes.match(secret, input, counter(), -1);
        if (matched < 0) throw invalid();
        database.update("INSERT INTO customer_mfa (customer_id, encrypted_secret, last_counter) VALUES (?, ?, ?)",
                customer.id, codes.encrypt(customer.id, secret), matched);
        List<String> backup = IntStream.range(0, 8).mapToObj(index -> codes.recoveryCode()).toList();
        database.batchUpdate("INSERT INTO customer_mfa_backup (customer_id, code_hash) VALUES (?, ?)",
                backup.stream().map(value -> new Object[] { customer.id, AuthenticatorCodes.hash(compact(value)) }).toList());
        revoke(customer.id);
        return backup;
    }

    @Transactional
    void disable(String email, long version, String input) {
        var customer = account(email, true);
        if (version != customer.version || !verify(customer.id, input)) throw setupExpired();
        database.update("DELETE FROM customer_mfa WHERE customer_id = ?", customer.id);
        revoke(customer.id);
    }

    void checkout(long customer, String input) {
        verify(customer, input);
    }

    private boolean verify(long customer, String input) {
        var record = database.query("""
                SELECT encrypted_secret, last_counter FROM customer_mfa WHERE customer_id = ? FOR UPDATE
                """, (row, index) -> new Factor(row.getString(1), row.getLong(2)), customer).stream().findFirst();
        if (record.isEmpty()) return false;
        if (input == null || input.isBlank()) {
            throw problem(HttpStatus.CONFLICT, "mfa_required", "Enter a fresh authenticator code to continue.");
        }
        limits.check("mfa-verify", Long.toString(customer), 12);
        String provided = compact(input);
        if (provided.matches("[A-F0-9]{24}")) {
            if (database.update("DELETE FROM customer_mfa_backup WHERE customer_id = ? AND code_hash = ?",
                    customer, AuthenticatorCodes.hash(provided)) == 1) return true;
        } else if (provided.matches("[0-9]{6}")) {
            Factor factor = record.get();
            long matched = AuthenticatorCodes.match(codes.decrypt(customer, factor.secret), provided, counter(), factor.last);
            if (matched >= 0) {
                database.update("UPDATE customer_mfa SET last_counter = ? WHERE customer_id = ?", matched, customer);
                return true;
            }
        }
        throw invalid();
    }

    private void revoke(long customer) {
        database.update("UPDATE customer_account SET session_version = session_version + 1 WHERE id = ?", customer);
        database.update("DELETE FROM customer_trusted_device WHERE customer_id = ?", customer);
    }

    private static long counter() { return Instant.now().getEpochSecond() / 30; }

    private static String compact(String code) {
        return code.trim().replace("-", "").replace(" ", "").toUpperCase(Locale.ROOT);
    }

    static MfaProblem setupExpired() {
        return problem(HttpStatus.CONFLICT, "mfa_setup_expired", "This setup has expired. Sign in again and reopen setup.");
    }

    static MfaProblem unavailable() {
        return problem(HttpStatus.SERVICE_UNAVAILABLE, "mfa_unavailable", "Authenticator verification is temporarily unavailable.");
    }

    private static MfaProblem invalid() {
        return problem(HttpStatus.BAD_REQUEST, "mfa_invalid", "That code is invalid or already used. Try the next code or use a recovery code.");
    }

    static MfaProblem problem(HttpStatus status, String code, String message) {
        return new MfaProblem(status, code, message);
    }

    record Account(long id, long version) {}
    private record Factor(String secret, long last) {}
    static final class MfaProblem extends RuntimeException {
        final HttpStatus status;
        final String code;

        MfaProblem(HttpStatus status, String code, String message) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }
}
