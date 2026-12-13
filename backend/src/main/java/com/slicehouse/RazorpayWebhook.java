package com.slicehouse;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class RazorpayWebhook {
    static final String PATH = "/api/payments/razorpay/webhook";
    private static final int MAX_BODY = 64 * 1024;
    private final RazorpayPayments payments;

    RazorpayWebhook(RazorpayPayments payments) {
        this.payments = payments;
    }

    @PostMapping(path = PATH, consumes = "application/json")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void receive(HttpServletRequest request, @RequestHeader("X-Razorpay-Signature") String signature,
                 @RequestHeader("X-Razorpay-Event-Id") String event) throws IOException {
        byte[] body = request.getInputStream().readNBytes(MAX_BODY + 1);
        if (body.length > MAX_BODY) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        payments.webhook(body, signature, event);
    }
}
