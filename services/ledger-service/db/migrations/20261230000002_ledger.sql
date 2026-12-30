-- migrate:up
CREATE TABLE ledger_accounts (
    id          smallint PRIMARY KEY,
    code        text NOT NULL UNIQUE,
    name        text NOT NULL,
    type        text NOT NULL CHECK (type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    normal_side text NOT NULL CHECK (normal_side IN ('DEBIT', 'CREDIT'))
);

CREATE TABLE journal_entries (
    id             uuid PRIMARY KEY,
    event_id       uuid NOT NULL UNIQUE,
    event_type     text NOT NULL,
    transaction_id uuid NOT NULL,
    transaction_no text NOT NULL,
    order_id       uuid NOT NULL,
    description    text NOT NULL,
    amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
    -- The currency is here and not on the lines, so one journal cannot mix currencies.
    currency       char(3) NOT NULL,
    -- Whole milliseconds, because all three services store and compare this time.
    occurred_at    timestamptz(3) NOT NULL,
    posted_at      timestamptz NOT NULL DEFAULT now(),
    -- A transaction can be posted once and reversed once, but never posted twice.
    UNIQUE (transaction_id, event_type)
);

CREATE INDEX journal_entries_posted ON journal_entries (posted_at DESC, id);

CREATE TABLE ledger_entries (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    journal_id   uuid NOT NULL REFERENCES journal_entries,
    account_id   smallint NOT NULL REFERENCES ledger_accounts,
    direction    text NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_minor bigint NOT NULL CHECK (amount_minor > 0)
);

CREATE INDEX ledger_entries_journal ON ledger_entries (journal_id);
CREATE INDEX ledger_entries_account ON ledger_entries (account_id);

-- Runs when the transaction commits, so a journal and its lines can be inserted one after another.
-- Comparing with the journal's own amount also refuses a balanced pair added to a posted journal.
CREATE FUNCTION check_journal_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    checked_id uuid;
    expected   bigint;
    debits     numeric;
    credits    numeric;
BEGIN
    IF TG_TABLE_NAME = 'journal_entries' THEN
        checked_id := NEW.id;
    ELSE
        checked_id := NEW.journal_id;
    END IF;

    SELECT amount_minor INTO expected FROM journal_entries WHERE id = checked_id;
    SELECT coalesce(sum(amount_minor) FILTER (WHERE direction = 'DEBIT'), 0),
           coalesce(sum(amount_minor) FILTER (WHERE direction = 'CREDIT'), 0)
      INTO debits, credits FROM ledger_entries WHERE journal_id = checked_id;

    IF debits <> expected OR credits <> expected THEN
        RAISE EXCEPTION 'Journal % is not balanced: amount %, debits %, credits %',
            checked_id, expected, debits, credits USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER journal_has_balanced_lines AFTER INSERT ON journal_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balance();
CREATE CONSTRAINT TRIGGER line_keeps_journal_balanced AFTER INSERT ON ledger_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balance();

-- Permissions already stop the app login. This also stops the owner login from rewriting history.
CREATE FUNCTION reject_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Posted ledger records cannot be changed or removed';
END $$;

CREATE TRIGGER journal_entries_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON journal_entries
    FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();
CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON ledger_entries
    FOR EACH STATEMENT EXECUTE FUNCTION reject_ledger_change();

INSERT INTO ledger_accounts (id, code, name, type, normal_side) VALUES
    (1, '1010', 'Payment Gateway Clearing', 'ASSET', 'DEBIT'),
    (2, '4000', 'Ticket Sales Revenue', 'REVENUE', 'CREDIT');

GRANT SELECT ON ledger_accounts, journal_entries, ledger_entries TO ledger_app;
GRANT INSERT ON journal_entries, ledger_entries TO ledger_app;

-- migrate:down
DROP TABLE ledger_entries, journal_entries, ledger_accounts;
DROP FUNCTION check_journal_balance, reject_ledger_change;
