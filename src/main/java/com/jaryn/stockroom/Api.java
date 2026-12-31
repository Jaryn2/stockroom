package com.jaryn.stockroom;

import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.ResponseEntity;

@RestController
@RequestMapping("/api")
public class Api {
    private final StockService stock;
    private final BoardUpdates board;
    public Api(StockService stock, BoardUpdates board) { this.stock = stock; this.board = board; }
    public record Line(@NotBlank @Size(max=40) String sku, @Min(1) @Max(10000) int quantity) {}
    public record CreateOrder(@NotBlank @Size(max=120) String customer, @NotEmpty @Size(max=30) List<@Valid Line> items,
        @NotBlank @Size(max=80) String key) {}
    public record Move(@Min(0) int version, @NotBlank @Size(max=80) String key) {}
    public record Adjustment(@NotBlank String sku, @Min(-10000) @Max(10000) int delta, @NotBlank @Size(max=300) String reason) {}
    public record Review(boolean approve) {}

    @GetMapping("/health") Map<String, String> health() { stock.checkInventory(); return Map.of("status", "ok"); }
    @GetMapping("/session") Map<String, Object> session(Authentication auth, CsrfToken csrf) {
        return Map.of("user", auth == null ? "" : auth.getName(), "csrf", csrf.getToken(),
            "manager", auth != null && auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_MANAGER")));
    }
    @GetMapping("/products") Object products() { return stock.products(); }
    @GetMapping("/orders") Object orders() { return board.orders(stock::orders); }
    @GetMapping("/adjustments") Object adjustments() { return stock.adjustments(); }
    @GetMapping("/audit") Object audit() { return stock.auditLog(); }
    @PostMapping("/orders") Object create(@Valid @RequestBody CreateOrder request, Authentication auth) { return stock.create(request, auth.getName()); }
    @PostMapping("/orders/{id}/pick") Object pick(@PathVariable long id, @Valid @RequestBody Move request, Authentication auth) { return stock.move(id, request, auth.getName(), false); }
    @PostMapping("/orders/{id}/load") Object load(@PathVariable long id, @Valid @RequestBody Move request, Authentication auth) { return stock.move(id, request, auth.getName(), true); }
    @PostMapping("/adjustments") void adjust(@Valid @RequestBody Adjustment request, Authentication auth) { stock.requestAdjustment(request, auth.getName()); }
    @PostMapping("/adjustments/{id}/review") void review(@PathVariable long id, @RequestBody Review request, Authentication auth) { stock.review(id, request.approve(), auth.getName()); }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> conflict(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("detail", Objects.requireNonNullElse(error.getReason(), "Request failed.")));
    }
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> invalid(MethodArgumentNotValidException error) {
        return ResponseEntity.badRequest().body(Map.of("detail", "Check the fields. Quantities must be whole numbers from 1 to 10,000."));
    }
}
