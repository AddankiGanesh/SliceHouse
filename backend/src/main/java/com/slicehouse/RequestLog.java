package com.slicehouse;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerMapping;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class RequestLog extends OncePerRequestFilter {
    static final String REQUEST_HEADER = "X-Request-Id";
    static final String TRACE_HEADER = "X-SliceHouse-Trace";
    private static final Logger log = LoggerFactory.getLogger(RequestLog.class);
    private static final Pattern UUID_V4 = Pattern.compile("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}");

    static boolean validId(String value) {
        return value != null && UUID_V4.matcher(value).matches();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith("/api/") || BrowserEvents.PATH.equals(path);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String requestId = UUID.randomUUID().toString();
        String trace = request.getHeader(TRACE_HEADER);
        response.setHeader(REQUEST_HEADER, requestId);
        long start = System.nanoTime();
        int failedStatus = 0;
        try (var requestContext = MDC.putCloseable("requestId", requestId);
             var traceContext = MDC.putCloseable("traceId", validId(trace) ? trace : "-")) {
            try {
                chain.doFilter(request, response);
            } catch (ServletException | IOException | RuntimeException failure) {
                failedStatus = 500;
                Throwable cause = failure.getCause() == null ? failure : failure.getCause();
                String source = java.util.Arrays.stream(cause.getStackTrace())
                        .filter(frame -> frame.getClassName().startsWith("com.slicehouse."))
                        .findFirst().map(StackTraceElement::toString).orElse("-");
                log.atError().addKeyValue("event", "api_exception").addKeyValue("exception.type", cause.getClass().getName())
                        .addKeyValue("source", source).log("API request threw an exception");
                throw failure;
            } finally {
                completed(request, failedStatus == 0 ? response.getStatus() : failedStatus,
                        TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
            }
        }
    }

    private void completed(HttpServletRequest request, int status, long elapsedMs) {
        Object matched = request.getAttribute(HandlerMapping.BEST_MATCHING_HANDLER_ATTRIBUTE);
        String source = matched instanceof HandlerMethod handler
                ? handler.getBeanType().getSimpleName() + ".java#" + handler.getMethod().getName() : "security-or-unmapped";
        Object mapping = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        String route = matched instanceof HandlerMethod && mapping != null ? mapping.toString() : "unmapped";
        // These requests run in the background during ordinary browsing.
        boolean routine = (HealthController.STATUS_PATH.equals(route) && status == 200)
                || ((request.getContextPath() + "/api/auth/me").equals(request.getRequestURI()) && status == 401)
                || ("/api/auth/csrf".equals(route) && status < 400);
        var level = status >= 500 ? log.atError() : routine ? log.atDebug() : status >= 400 ? log.atWarn() : log.atInfo();
        String method = switch (request.getMethod()) {
            case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS" -> request.getMethod();
            default -> "OTHER";
        };
        level.addKeyValue("event", "api_request").addKeyValue("http.request.method", method)
                .addKeyValue("http.route", route).addKeyValue("http.response.status_code", status)
                .addKeyValue("duration_ms", elapsedMs).addKeyValue("source", source).log("API request completed");
    }
}
