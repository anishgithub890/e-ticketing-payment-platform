-- migrate:up
-- The accepted payment event of each paid order. A repeated event is compared with it.
-- Orders paid before this migration have no row: their transaction exists only in the Payment Service.
CREATE TABLE payment_events (
    event_id       uuid PRIMARY KEY,
    event_type     text NOT NULL,
    order_id       uuid NOT NULL UNIQUE REFERENCES orders,
    payment_id     uuid NOT NULL UNIQUE,
    transaction_id uuid NOT NULL UNIQUE,
    transaction_no text NOT NULL UNIQUE,
    amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
    currency       char(3) NOT NULL,
    method         text NOT NULL,
    -- Whole milliseconds, because all three services store and compare this time.
    occurred_at    timestamptz(3) NOT NULL,
    received_at    timestamptz NOT NULL DEFAULT now()
);

-- Permissions already stop the app login. This also stops the owner login from rewriting history.
CREATE FUNCTION reject_payment_event_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Accepted payment events cannot be changed or removed';
END $$;

CREATE TRIGGER payment_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON payment_events
    FOR EACH STATEMENT EXECUTE FUNCTION reject_payment_event_change();

GRANT SELECT, INSERT ON payment_events TO ticket_app;

-- migrate:down
DROP TABLE payment_events;
DROP FUNCTION reject_payment_event_change;
