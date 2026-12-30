-- migrate:up
CREATE TABLE payments (
    id                  uuid PRIMARY KEY,
    -- One payment per order, whatever the application does.
    order_id            uuid NOT NULL UNIQUE,
    status              text NOT NULL CHECK (status IN ('CREATED', 'PROCESSING', 'SUCCEEDED', 'CANCELLED')),
    amount_minor        bigint NOT NULL CHECK (amount_minor > 0),
    currency            char(3) NOT NULL,
    checkout_token_hash bytea NOT NULL CHECK (octet_length(checkout_token_hash) = 32),
    -- No fixed list of methods, so a new method needs no migration.
    method              text,
    -- Only what may be shown to the customer, such as card brand and last four digits.
    method_details      jsonb,
    confirm_key         uuid,
    confirm_fingerprint bytea,
    process_after       timestamptz,
    -- Whole seconds, so every language compares the same value.
    expires_at          timestamptz(0) NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payments_processing_has_due_time CHECK (status <> 'PROCESSING' OR process_after IS NOT NULL),
    CONSTRAINT payments_confirmed_has_method CHECK (
        status NOT IN ('PROCESSING', 'SUCCEEDED')
        OR (method IS NOT NULL AND method_details IS NOT NULL
            AND confirm_key IS NOT NULL AND confirm_fingerprint IS NOT NULL)),
    -- Target for the foreign key that keeps a transaction equal to its payment.
    CONSTRAINT payments_facts UNIQUE (id, order_id, amount_minor, currency)
);

CREATE INDEX payments_due ON payments (process_after) WHERE status = 'PROCESSING';

CREATE TABLE transactions (
    id                uuid PRIMARY KEY,
    transaction_no    text NOT NULL UNIQUE,
    -- A payment can succeed only once.
    payment_id        uuid NOT NULL UNIQUE,
    order_id          uuid NOT NULL,
    payment_reference text NOT NULL UNIQUE,
    method            text NOT NULL,
    amount_minor      bigint NOT NULL,
    currency          char(3) NOT NULL,
    -- Whole milliseconds, because all three services store and compare this time.
    completed_at      timestamptz(3) NOT NULL,
    FOREIGN KEY (payment_id, order_id, amount_minor, currency)
        REFERENCES payments (id, order_id, amount_minor, currency)
);

CREATE INDEX transactions_completed ON transactions (completed_at DESC, id);

-- Permissions already stop the app login. This also stops the owner login from rewriting history.
CREATE FUNCTION reject_transaction_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Transactions cannot be changed or removed';
END $$;

CREATE TRIGGER transactions_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON transactions
    FOR EACH STATEMENT EXECUTE FUNCTION reject_transaction_change();

CREATE TABLE outbox_events (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id        uuid NOT NULL,
    payment_id      uuid NOT NULL REFERENCES payments,
    event_type      text NOT NULL,
    destination     text NOT NULL,
    payload         jsonb NOT NULL,
    attempts        integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    last_error      text,
    delivered_at    timestamptz,
    UNIQUE (event_id, destination),
    -- One event per payment, type and receiver.
    UNIQUE (payment_id, event_type, destination)
);

CREATE INDEX outbox_events_waiting ON outbox_events (destination, next_attempt_at) WHERE delivered_at IS NULL;

-- Order, amount, currency, token hash and deadline cannot be changed after registration.
-- Transactions can only be added. Events can be delivered, but not edited or removed.
GRANT SELECT, INSERT ON payments, transactions, outbox_events TO payment_app;
GRANT UPDATE (status, method, method_details, confirm_key, confirm_fingerprint, process_after, updated_at)
    ON payments TO payment_app;
GRANT UPDATE (attempts, next_attempt_at, last_error, delivered_at) ON outbox_events TO payment_app;

-- migrate:down
DROP TABLE outbox_events, transactions, payments;
DROP FUNCTION reject_transaction_change;
