-- migrate:up
-- With these, a repeated event can be compared in full. Journals posted earlier keep NULL,
-- because posted records are never changed. The service fills both for every new journal.
ALTER TABLE journal_entries
    ADD COLUMN payment_id uuid,
    ADD COLUMN method text,
    -- A payment or reference must not be booked twice under different transactions.
    ADD UNIQUE (payment_id, event_type),
    ADD UNIQUE (transaction_no, event_type);

-- migrate:down
ALTER TABLE journal_entries DROP COLUMN payment_id, DROP COLUMN method,
    DROP CONSTRAINT journal_entries_transaction_no_event_type_key;
