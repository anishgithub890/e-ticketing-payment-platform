-- migrate:up
CREATE TABLE admin_users (
    id            uuid PRIMARY KEY,
    username      text NOT NULL CHECK (username <> ''),
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL
);

CREATE UNIQUE INDEX admin_users_username ON admin_users (lower(username));

-- The service keeps this table in step with the configured administrator, so it may also remove one.
GRANT SELECT, INSERT, DELETE ON admin_users TO ticket_app;
GRANT UPDATE (password_hash) ON admin_users TO ticket_app;

-- Reconciliation counts paid orders up to a point in time.
CREATE INDEX orders_paid ON orders (paid_at) WHERE status = 'PAID';

-- migrate:down
DROP INDEX orders_paid;
DROP TABLE admin_users;
