package com.slicehouse;

import java.util.Locale;
import java.util.Optional;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class GoogleAccounts {
    private final JdbcTemplate database;
    private final TransactionTemplate transactions;

    GoogleAccounts(JdbcTemplate database, TransactionTemplate transactions) {
        this.database = database;
        this.transactions = transactions;
    }

    String resolve(OidcUser user, String linkingAccount) {
        String subject = user.getSubject();
        if (subject == null || subject.isBlank() || subject.length() > 255) throw new Problem("failed");
        try {
            return transactions.execute(status -> resolve(subject, user, linkingAccount));
        } catch (DuplicateKeyException exception) {
            // Another callback or password registration may have claimed this identity or email.
            if (linkingAccount != null) throw new Problem("link-conflict");
            return linkedEmail(subject).orElseThrow(() -> new Problem("existing-account"));
        }
    }

    private String resolve(String subject, OidcUser user, String linkingAccount) {
        if (linkingAccount != null) {
            Long customer = database.query("""
                    SELECT id FROM customer_account WHERE email = ? FOR UPDATE
                    """, (row, index) -> row.getLong(1), linkingAccount).stream().findFirst()
                    .orElseThrow(() -> new Problem("failed"));
            var linked = linkedEmail(subject);
            if (linked.isPresent()) {
                if (linked.get().equals(linkingAccount)) return linkingAccount;
                throw new Problem("link-conflict");
            }
            var existingProvider = database.query("SELECT subject FROM google_identity WHERE customer_id = ?",
                    (row, index) -> row.getString(1), customer);
            if (!existingProvider.isEmpty()) throw new Problem("link-conflict");
            associate(subject, customer);
            return linkingAccount;
        }

        // The provider subject identifies returning users, including those whose Google email changed.
        var linked = linkedEmail(subject);
        if (linked.isPresent()) return linked.get();

        String email = user.getEmail();
        if (!Boolean.TRUE.equals(user.getEmailVerified()) || email == null || email.isBlank() || email.length() > 254) {
            throw new Problem("unverified-email");
        }
        // Google is authoritative for Gmail and accounts on a hosted Workspace domain.
        email = email.strip().toLowerCase(Locale.ROOT);
        String hostedDomain = user.getClaimAsString("hd");
        if (email.indexOf('@') <= 0 || (!email.endsWith("@gmail.com") && (hostedDomain == null || hostedDomain.isBlank()))) {
            throw new Problem("unverified-email");
        }
        // A Google email match alone must never grant access to an established account.
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM customer_account WHERE email = ?)", Boolean.class, email))) {
            throw new Problem("existing-account");
        }
        String name = user.getFullName();
        if (name == null || name.isBlank()) name = email.substring(0, email.indexOf('@'));
        name = name.strip();
        if (name.length() > 100) name = name.substring(0, Character.isHighSurrogate(name.charAt(99)) ? 99 : 100);
        database.update("INSERT INTO customer_account (email, display_name) VALUES (?, ?)", email, name);
        Long customer = database.queryForObject("SELECT id FROM customer_account WHERE email = ?", Long.class, email);
        associate(subject, customer);
        return email;
    }

    private Optional<String> linkedEmail(String subject) {
        return database.query("""
                SELECT account.email FROM google_identity identity_link
                JOIN customer_account account ON account.id = identity_link.customer_id
                WHERE identity_link.subject = ?
                """, (row, index) -> row.getString(1), subject).stream().findFirst();
    }

    private void associate(String subject, long customer) {
        database.update("INSERT INTO google_identity (subject, customer_id) VALUES (?, ?)", subject, customer);
    }

    static final class Problem extends RuntimeException {
        final String status;
        Problem(String status) { this.status = status; }
    }
}
