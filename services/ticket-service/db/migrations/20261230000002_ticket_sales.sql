-- migrate:up
CREATE TABLE ticket_types (
    id          smallint PRIMARY KEY,
    code        text NOT NULL UNIQUE,
    name        text NOT NULL,
    price_minor bigint NOT NULL CHECK (price_minor > 0),
    currency    char(3) NOT NULL CHECK (currency = 'AED')
);

CREATE TABLE ticket_inventory (
    ticket_type_id smallint PRIMARY KEY REFERENCES ticket_types,
    quota          integer NOT NULL CHECK (quota >= 0),
    reserved       integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    sold           integer NOT NULL DEFAULT 0 CHECK (sold >= 0),
    -- Last line of defence against overselling, whatever the application does.
    CONSTRAINT ticket_inventory_not_oversold CHECK (reserved + sold <= quota)
);

CREATE TABLE orders (
    id                  uuid PRIMARY KEY,
    status              text NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'PAID', 'EXPIRED')),
    total_minor         bigint NOT NULL CHECK (total_minor > 0),
    currency            char(3) NOT NULL CHECK (currency = 'AED'),
    idempotency_key     uuid NOT NULL UNIQUE,
    request_hash        bytea NOT NULL,
    checkout_token_hash bytea NOT NULL,
    token_key_id        text NOT NULL,
    payment_id          uuid UNIQUE,
    -- Whole seconds, so every language compares the same value.
    expires_at          timestamptz(0) NOT NULL,
    created_at          timestamptz NOT NULL,
    paid_at             timestamptz,
    CONSTRAINT orders_paid_has_time CHECK ((status = 'PAID') = (paid_at IS NOT NULL)),
    CONSTRAINT orders_paid_has_payment CHECK (status <> 'PAID' OR payment_id IS NOT NULL)
);

CREATE INDEX orders_pending_expiry ON orders (expires_at) WHERE status = 'PENDING_PAYMENT';

CREATE TABLE order_items (
    order_id         uuid NOT NULL REFERENCES orders,
    ticket_type_id   smallint NOT NULL REFERENCES ticket_types,
    quantity         integer NOT NULL CHECK (quantity BETWEEN 1 AND 10),
    -- The price when the order was placed. Later price changes never rewrite it.
    unit_price_minor bigint NOT NULL CHECK (unit_price_minor > 0),
    PRIMARY KEY (order_id, ticket_type_id)
);

CREATE INDEX order_items_ticket_type ON order_items (ticket_type_id);

-- Prices in fils: 100.00 AED = 10000.
INSERT INTO ticket_types (id, code, name, price_minor, currency) VALUES
    (1, 'GOLD', 'Gold', 10000, 'AED'),
    (2, 'PREMIUM', 'Premium', 20000, 'AED'),
    (3, 'VIP', 'VIP', 50000, 'AED');
INSERT INTO ticket_inventory (ticket_type_id, quota) VALUES (1, 100), (2, 100), (3, 100);

-- The app login can change only what the business process changes.
-- Prices, quotas, order totals and order items cannot be altered after the fact.
GRANT SELECT ON ticket_types, ticket_inventory, orders, order_items TO ticket_app;
GRANT INSERT ON orders, order_items TO ticket_app;
GRANT UPDATE (reserved, sold) ON ticket_inventory TO ticket_app;
GRANT UPDATE (status, payment_id, paid_at) ON orders TO ticket_app;

-- migrate:down
DROP TABLE order_items, orders, ticket_inventory, ticket_types;
