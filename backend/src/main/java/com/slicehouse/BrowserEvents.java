package com.slicehouse;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class BrowserEvents {
    static final String PATH = "/api/browser-events";
    private static final int MAX_BYTES = 8192;
    private static final int MAX_EVENTS = 12;
    private static final Pattern SCRIPT_NAME = Pattern.compile("[A-Za-z][A-Za-z0-9_-]{0,95}\\.(js|jsx|ts|tsx)");
    private static final Logger log = LoggerFactory.getLogger(BrowserEvents.class);
    private final ObjectMapper mapper;
    private final AuthRateLimits limits;

    BrowserEvents(ObjectMapper mapper, AuthRateLimits limits) {
        this.mapper = mapper;
        this.limits = limits;
    }

    @PostMapping(value = PATH, consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void record(HttpServletRequest request) throws IOException {
        // The endpoint only accepts diagnostics. It cannot act on a customer's session.
        if (!"same-origin".equals(request.getHeader("Sec-Fetch-Site"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        limits.check("browser-events-ip", request.getRemoteAddr(), 900);
        byte[] payload = request.getInputStream().readNBytes(MAX_BYTES + 1);
        if (payload.length > MAX_BYTES) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        Batch batch;
        try {
            batch = mapper.readValue(payload, Batch.class);
        } catch (JsonProcessingException invalid) {
            throw invalidEvents();
        }
        if (batch == null || !RequestLog.validId(batch.traceId) || batch.events == null || batch.events.isEmpty()
                || batch.events.size() > MAX_EVENTS || batch.events.stream().anyMatch(event -> !valid(event))) {
            throw invalidEvents();
        }
        limits.check("browser-events-trace", batch.traceId, 240);
        for (Event event : batch.events) {
            var level = switch (event.action) {
                case RUNTIME_ERROR, PAYMENT_FAILED -> log.atError();
                case API_FAILED -> event.status == null || event.status >= 500 ? log.atError() : log.atWarn();
                default -> log.atInfo();
            };
            level.addKeyValue("event", "browser_action").addKeyValue("action", event.action)
                    .addKeyValue("page", event.page).addKeyValue("source", event.source.file)
                    .addKeyValue("traceId", batch.traceId);
            if (event.requestId != null) level.addKeyValue("requestId", event.requestId);
            if (event.status != null) level.addKeyValue("http.response.status_code", event.status);
            if (event.script != null) level.addKeyValue("script", event.script);
            if (event.line != null) level.addKeyValue("line", event.line);
            level.log("Storefront event");
        }
    }

    private boolean valid(Event event) {
        return event != null && event.action != null && event.page != null && event.source != null
                && (event.requestId == null || RequestLog.validId(event.requestId))
                && (event.status == null || event.status >= 400 && event.status <= 599)
                && (event.script == null || SCRIPT_NAME.matcher(event.script).matches())
                && (event.line == null || event.line > 0 && event.line <= 1_000_000);
    }

    private ResponseStatusException invalidEvents() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    record Batch(String traceId, List<Event> events) {}
    record Event(Action action, Page page, Source source, String requestId, Integer status, String script, Integer line) {}
    enum Action {
        PAGE_VIEW, CLICK, FORM_SUBMIT, OPTION_CHANGE, CART_ADD, CART_REMOVE, CART_OPEN, CHECKOUT_OPEN,
        COUPONS_OPEN, COUPON_APPLY, MENU_SEARCH, CATEGORY_SELECT, API_FAILED, PAYMENT_FAILED, RUNTIME_ERROR
    }
    enum Page { HOME, MENU, DEALS, BUILDER, RESET_PASSWORD }
    enum Source {
        STOREFRONT("App.tsx"), ACCOUNT("AccountForm.tsx"), LOCATION("LocationPicker.tsx"),
        RECOVERY("PasswordRecovery.tsx"), ORDER_HISTORY("OrderHistory.tsx"),
        AUTH_API("auth.ts"), ORDER_API("orders.ts"), ADDRESS_API("fulfillment.ts"),
        PAYMENT("razorpayCheckout.ts"), BROWSER("browserEvents.ts"), ROOT("main.tsx"),
        TWO_FACTOR("TwoFactor.tsx"), GOOGLE_SIGN_IN("GoogleSignIn.tsx");

        final String file;
        Source(String file) { this.file = file; }
    }
}
