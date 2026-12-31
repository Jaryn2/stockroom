package com.jaryn.stockroom;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class StockService {
    private final JdbcTemplate db;
    public StockService(JdbcTemplate db) { this.db = db; }

    public void checkInventory() {
        // Check read access even when the inventory is empty.
        db.queryForObject("SELECT EXISTS (SELECT 1 FROM products)", Boolean.class);
    }

    public List<Map<String, Object>> products() {
        return db.queryForList("SELECT * FROM products ORDER BY aisle");
    }

    public List<Map<String, Object>> orders() {
        var rows = db.queryForList("SELECT * FROM orders ORDER BY id DESC LIMIT 100");
        if (rows.isEmpty()) return rows;
        // Use the IDs from this page, even if new orders arrive between reads.
        var byOrder = new HashMap<Long, List<Map<String, Object>>>();
        for (var row : rows) {
            var lines = new ArrayList<Map<String, Object>>();
            byOrder.put(((Number) row.get("id")).longValue(), lines);
            row.put("items", lines);
        }
        var slots = String.join(",", Collections.nCopies(rows.size(), "?"));
        var lines = db.queryForList(
            "SELECT i.*, p.name, p.aisle, p.on_hand FROM order_items i JOIN products p USING(sku) " +
            "WHERE i.order_id IN (" + slots + ") ORDER BY i.order_id, i.sku", byOrder.keySet().toArray());
        for (var line : lines)
            byOrder.get(((Number) line.get("order_id")).longValue()).add(line);
        return rows;
    }

    private List<Map<String, Object>> items(long id) {
        return db.queryForList("SELECT i.*, p.name, p.aisle, p.on_hand FROM order_items i JOIN products p USING(sku) WHERE order_id=? ORDER BY sku", id);
    }

    private Map<String, Object> order(long id, boolean lock) {
        var rows = db.queryForList("SELECT * FROM orders WHERE id=?" + (lock ? " FOR UPDATE" : ""), id);
        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Order was not found.");
        var row = rows.getFirst();
        if (!lock) row.put("items", items(id));
        return row;
    }

    private void audit(String actor, String action, String detail) {
        db.update("INSERT INTO audit(actor, action, detail) VALUES (?, ?, ?)", actor, action, detail);
        db.update("UPDATE board_revision SET revision=revision+1 WHERE id=1");
    }

    // The key lock also covers two copies of the same request arriving together.
    private Long previous(String key, String fingerprint) {
        db.queryForList("SELECT pg_advisory_xact_lock(hashtext(?))", key);
        var rows = db.queryForList("SELECT * FROM request_keys WHERE key=?", key);
        if (rows.isEmpty()) return null;
        if (!rows.getFirst().get("fingerprint").equals(fingerprint))
            throw new ResponseStatusException(CONFLICT, "That request key was used for a different action.");
        return ((Number) rows.getFirst().get("order_id")).longValue();
    }

    @Transactional
    public Map<String, Object> create(Api.CreateOrder request, String actor) {
        String fingerprint = actor + ":create:" + request.customer() + ":" + request.items();
        Long existing = previous(request.key(), fingerprint);
        if (existing != null) return order(existing, false);
        var skus = request.items().stream().map(Api.Line::sku).toList();
        if (new HashSet<>(skus).size() != skus.size())
            throw new ResponseStatusException(BAD_REQUEST, "Use one line per product.");
        // Validate the entire order in one read, retaining the first unknown SKU.
        var slots = String.join(",", Collections.nCopies(skus.size(), "?"));
        var known = new HashSet<>(db.queryForList(
            "SELECT sku FROM products WHERE sku IN (" + slots + ")", String.class, skus.toArray()));
        for (String sku : skus) {
            if (!known.contains(sku))
                throw new ResponseStatusException(BAD_REQUEST, "Unknown product: " + sku);
        }
        var created = db.queryForMap("INSERT INTO orders(customer) VALUES (?) RETURNING *", request.customer().trim());
        long id = ((Number) created.get("id")).longValue();
        // The API allows at most 30 lines. Bind their values in one INSERT.
        var values = String.join(",", Collections.nCopies(skus.size(), "(?, ?, ?)"));
        var params = new ArrayList<Object>(skus.size() * 3);
        for (var line : request.items()) {
            params.add(id);
            params.add(line.sku());
            params.add(line.quantity());
        }
        db.update("INSERT INTO order_items(order_id, sku, quantity) VALUES " + values, params.toArray());
        db.update("INSERT INTO request_keys VALUES (?, ?, ?)", request.key(), fingerprint, id);
        audit(actor, "Order created", "Order #" + id + " for " + request.customer());
        created.put("items", items(id));
        return created;
    }

    @Transactional
    public Map<String, Object> move(long id, Api.Move request, String actor, boolean load) {
        String fingerprint = actor + ":" + id + ":" + request.version() + ":" + load;
        Long existing = previous(request.key(), fingerprint);
        if (existing != null) return order(existing, false);
        var current = order(id, true);
        if (((Number) current.get("version")).intValue() != request.version())
            throw new ResponseStatusException(CONFLICT, "This order changed. Refresh and try again.");
        String status = (String) current.get("status");
        if (load) {
            if (!status.equals("ready")) throw new ResponseStatusException(CONFLICT, "Pick every item before loading.");
            status = "loaded";
        } else {
            if (status.equals("ready") || status.equals("loaded"))
                throw new ResponseStatusException(CONFLICT, "This order has already been picked.");
            boolean shortage = false;
            // Lock products in SKU order so two pickers cannot take the same boxes.
            var lines = db.queryForList("""
                SELECT i.sku, i.quantity - i.picked AS remaining, p.on_hand
                FROM order_items i JOIN products p USING(sku)
                WHERE i.order_id=? ORDER BY i.sku FOR UPDATE OF p
                """, id);
            var products = new ArrayList<Object[]>();
            var picks = new ArrayList<Object[]>();
            for (var line : lines) {
                int remaining = (Integer) line.get("remaining");
                int taken = Math.min(remaining, (Integer) line.get("on_hand"));
                if (taken > 0) {
                    products.add(new Object[]{taken, line.get("sku")});
                    picks.add(new Object[]{taken, id, line.get("sku")});
                }
                shortage |= taken < remaining;
            }
            if (!picks.isEmpty()) {
                db.batchUpdate("UPDATE products SET on_hand=on_hand-?, version=version+1 WHERE sku=?", products);
                db.batchUpdate("UPDATE order_items SET picked=picked+? WHERE order_id=? AND sku=?", picks);
            }
            status = shortage ? "shortage" : "ready";
        }
        var updated = db.queryForMap("UPDATE orders SET status=?, version=version+1 WHERE id=? RETURNING *", status, id);
        db.update("INSERT INTO request_keys VALUES (?, ?, ?)", request.key(), fingerprint, id);
        audit(actor, load ? "Order loaded" : "Stock picked", "Order #" + id + " is " + status);
        updated.put("items", items(id));
        return updated;
    }

    public List<Map<String, Object>> adjustments() {
        return db.queryForList("SELECT a.*, p.name FROM adjustments a JOIN products p USING(sku) ORDER BY a.id DESC LIMIT 100");
    }

    @Transactional
    public void requestAdjustment(Api.Adjustment request, String actor) {
        if (request.delta() == 0) throw new ResponseStatusException(BAD_REQUEST, "The change cannot be zero.");
        var products = db.queryForList("SELECT version FROM products WHERE sku=?", request.sku());
        if (products.isEmpty()) throw new ResponseStatusException(BAD_REQUEST, "Unknown product.");
        db.update("INSERT INTO adjustments(sku, delta, reason, requested_by, base_version) VALUES (?, ?, ?, ?, ?)",
            request.sku(), request.delta(), request.reason().trim(), actor, products.getFirst().get("version"));
        audit(actor, "Stock change requested", request.sku() + ": " + request.delta() + ". " + request.reason());
    }

    @Transactional
    public void review(long id, boolean approve, String actor) {
        var rows = db.queryForList("SELECT * FROM adjustments WHERE id=? FOR UPDATE", id);
        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Stock change was not found.");
        var adjustment = rows.getFirst();
        if (!adjustment.get("status").equals("pending")) throw new ResponseStatusException(CONFLICT, "This change was already reviewed.");
        if (approve) {
            int changed = db.update("UPDATE products SET on_hand=on_hand+?, version=version+1 WHERE sku=? AND version=? AND on_hand+? >= 0",
                adjustment.get("delta"), adjustment.get("sku"), adjustment.get("base_version"), adjustment.get("delta"));
            if (changed == 0) throw new ResponseStatusException(CONFLICT, "Stock changed or would fall below zero. Reject this request and recount it.");
        }
        db.update("UPDATE adjustments SET status=?, reviewed_by=? WHERE id=?", approve ? "approved" : "rejected", actor, id);
        audit(actor, approve ? "Stock change approved" : "Stock change rejected", "Request #" + id);
    }

    public List<Map<String, Object>> auditLog() {
        return db.queryForList("SELECT * FROM audit ORDER BY id DESC LIMIT 100");
    }
}
