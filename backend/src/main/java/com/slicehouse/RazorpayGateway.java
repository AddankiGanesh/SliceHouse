package com.slicehouse;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Component
class RazorpayGateway {
    static final String CURRENCY = "INR";
    private final String keyId;
    private final String keySecret;
    private final String webhookSecret;
    private final Mode mode;
    private final RestClient http;

    RazorpayGateway(@Value("${SLICEHOUSE_RAZORPAY_KEY_ID:}") String keyId,
                    @Value("${SLICEHOUSE_RAZORPAY_KEY_SECRET:}") String keySecret,
                    @Value("${SLICEHOUSE_RAZORPAY_WEBHOOK_SECRET:}") String webhookSecret) {
        this.keyId = keyId.strip();
        this.keySecret = keySecret.strip();
        this.webhookSecret = webhookSecret;
        this.mode = this.keyId.matches("rzp_test_[A-Za-z0-9]+") ? Mode.TEST
                : this.keyId.matches("rzp_live_[A-Za-z0-9]+") ? Mode.LIVE : null;
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        var requests = new JdkClientHttpRequestFactory(client);
        requests.setReadTimeout(Duration.ofSeconds(8));
        http = RestClient.builder().baseUrl("https://api.razorpay.com/v1").requestFactory(requests)
                .defaultHeaders(headers -> headers.setBasicAuth(this.keyId, this.keySecret)).build();
    }

    boolean enabled() {
        return mode != null && !keySecret.isBlank();
    }

    Mode mode() {
        return mode;
    }

    String keyId() {
        return keyId;
    }

    void requireEnabled() {
        if (!enabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Online payments are unavailable.");
    }

    String createOrder(String receipt, long amount) {
        try {
            var order = http.post().uri("/orders").contentType(MediaType.APPLICATION_JSON).body(Map.of(
                    "receipt", receipt, "amount", amount, "currency", CURRENCY, "partial_payment", false))
                    .retrieve().body(GatewayOrder.class);
            if (order == null || !orderId(order.id()) || order.amount() != amount || !CURRENCY.equals(order.currency())
                    || !receipt.equals(order.receipt())) throw unavailable();
            return order.id();
        } catch (RestClientException exception) {
            throw unavailable();
        }
    }

    GatewayPayment payment(String paymentId) {
        try {
            var payment = http.get().uri("/payments/{id}", paymentId).retrieve().body(GatewayPayment.class);
            if (payment == null || !paymentId.equals(payment.id())) throw unavailable();
            return payment;
        } catch (RestClientException exception) {
            throw unavailable();
        }
    }

    List<GatewayPayment> orderPayments(String orderId) {
        try {
            var result = http.get().uri("/orders/{id}/payments", orderId).retrieve().body(PaymentList.class);
            if (result == null || result.items() == null) throw unavailable();
            return result.items();
        } catch (RestClientException exception) {
            throw unavailable();
        }
    }

    boolean checkoutSignature(String orderId, String paymentId, String signature) {
        return matches(keySecret, (orderId + "|" + paymentId).getBytes(StandardCharsets.UTF_8), signature);
    }

    boolean webhookSignature(byte[] body, String signature) {
        return enabled() && matches(webhookSecret, body, signature);
    }

    private static boolean matches(String key, byte[] message, String value) {
        if (key.isBlank() || value == null || !value.matches("[0-9a-fA-F]{64}")) return false;
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return MessageDigest.isEqual(mac.doFinal(message), HexFormat.of().parseHex(value));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Payment signature verification is unavailable", exception);
        }
    }

    static boolean orderId(String id) { return id != null && id.matches("order_[A-Za-z0-9]{1,48}"); }
    static boolean paymentId(String id) { return id != null && id.matches("pay_[A-Za-z0-9]{1,48}"); }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Razorpay could not respond. Retry this checkout to check its status.");
    }

    private record GatewayOrder(String id, long amount, String currency, String receipt) {}
    private record PaymentList(List<GatewayPayment> items) {}
    enum Mode {
        @JsonProperty("test") TEST,
        @JsonProperty("live") LIVE
    }
    record GatewayPayment(String id, @JsonProperty("order_id") String orderId, long amount,
                          String currency, String status, @JsonProperty("amount_refunded") Long amountRefunded) {}
}
