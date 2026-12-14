package com.slicehouse;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class OrderConfirmationMail {
    private static final Logger log = LoggerFactory.getLogger(OrderConfirmationMail.class);
    private final JdbcTemplate database;
    private final ObjectProvider<JavaMailSender> mail;
    private final String from;

    OrderConfirmationMail(JdbcTemplate database, ObjectProvider<JavaMailSender> mail,
                          @Value("${slicehouse.mail.from:}") String from) {
        this.database = database;
        this.mail = mail;
        this.from = from;
    }

    @Scheduled(fixedDelayString = "${slicehouse.orders.mail-poll-ms:2000}")
    void sendPending() {
        JavaMailSender sender = mail.getIfAvailable();
        if (sender == null || from.isBlank()) return;

        var pending = database.query("""
                SELECT job.order_id, job.attempts, orders.order_number, orders.total_paise, account.email,
                       CASE WHEN orders.payment = 'RAZORPAY' AND orders.razorpay_mode = 'TEST' THEN TRUE ELSE FALSE END
                FROM order_confirmation job JOIN customer_order orders ON orders.id = job.order_id
                JOIN customer_account account ON account.id = orders.customer_id
                WHERE job.sent_at IS NULL AND job.next_attempt_at <= ?
                ORDER BY job.next_attempt_at, job.order_id LIMIT 10
                """, (row, index) -> new Confirmation(row.getLong(1), row.getInt(2), row.getString(3),
                row.getLong(4), row.getString(5), row.getBoolean(6)), OffsetDateTime.now());
        for (var order : pending) {
            OffsetDateTime now = OffsetDateTime.now();
            // The lease allows recovery if this process stops during delivery.
            if (database.update("""
                    UPDATE order_confirmation SET next_attempt_at = ?, attempts = attempts + 1
                    WHERE order_id = ? AND sent_at IS NULL AND next_attempt_at <= ?
                    """, now.plusMinutes(2), order.id, now) == 0) continue;
            var message = new SimpleMailMessage();
            message.setFrom(from);
            message.setTo(order.email);
            message.setSubject((order.testPayment ? "Slice House test order " : "Slice House order ") + order.number);
            message.setText("Your Slice House order is confirmed.\n\nOrder number: " + order.number
                    + "\nTotal: INR " + BigDecimal.valueOf(order.totalPaise, 2).toPlainString()
                    + (order.testPayment ? "\nRazorpay Test Mode. No real money was charged." : "")
                    + "\n\nYou can find your receipt in Order history.");
            try {
                sender.send(message);
                database.update("UPDATE order_confirmation SET sent_at = ? WHERE order_id = ?",
                        OffsetDateTime.now(), order.id);
                log.atInfo().addKeyValue("event", "receipt_mail_submitted").addKeyValue("orderNumber", order.number)
                        .log("Order confirmation email submitted to the mail provider");
            } catch (MailException exception) {
                long minutes = 1L << Math.min(order.attempts, 6);
                database.update("UPDATE order_confirmation SET next_attempt_at = ? WHERE order_id = ?",
                        OffsetDateTime.now().plusMinutes(minutes), order.id);
                log.atWarn().addKeyValue("event", "receipt_mail_retry").addKeyValue("orderNumber", order.number)
                        .addKeyValue("retryInMinutes", minutes).addKeyValue("exception.type", exception.getClass().getName())
                        .log("Order confirmation email could not be sent. Delivery will retry");
            }
        }
    }

    private record Confirmation(long id, int attempts, String number, long totalPaise, String email, boolean testPayment) {}
}
