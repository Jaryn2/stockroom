CREATE TABLE IF NOT EXISTS products (
    sku text PRIMARY KEY, name text NOT NULL, aisle text NOT NULL,
    on_hand integer NOT NULL CHECK (on_hand >= 0), version integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer text NOT NULL, status text NOT NULL DEFAULT 'new', version integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
    order_id bigint REFERENCES orders(id), sku text REFERENCES products(sku),
    quantity integer NOT NULL CHECK (quantity > 0), picked integer NOT NULL DEFAULT 0,
    PRIMARY KEY (order_id, sku), CHECK (picked BETWEEN 0 AND quantity)
);
CREATE TABLE IF NOT EXISTS adjustments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku text REFERENCES products(sku), delta integer NOT NULL CHECK (delta <> 0),
    reason text NOT NULL, requested_by text NOT NULL, base_version integer NOT NULL,
    status text NOT NULL DEFAULT 'pending', reviewed_by text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor text NOT NULL, action text NOT NULL, detail text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS request_keys (
    key text PRIMARY KEY, fingerprint text NOT NULL, order_id bigint NOT NULL REFERENCES orders(id)
);
INSERT INTO products (sku, name, aisle, on_hand) VALUES
 ('BX-101', 'Original potato chips', 'A-01', 84),
 ('BX-204', 'Pretzel snack packs', 'A-04', 36),
 ('BX-305', 'Trail mix cartons', 'B-02', 8),
 ('BX-408', 'Sparkling water cases', 'C-03', 52)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS board_revision (
 id integer PRIMARY KEY CHECK (id=1),
 namespace text NOT NULL DEFAULT gen_random_uuid()::text,
 revision bigint NOT NULL DEFAULT 0
);
INSERT INTO board_revision(id) VALUES (1) ON CONFLICT DO NOTHING;
