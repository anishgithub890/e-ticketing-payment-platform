-- migrate:up
-- One row for each purchased ticket, added in the transaction that marks the order as paid.
-- Orders paid earlier get theirs from the service, which looks for paid orders without tickets.
CREATE TABLE issued_tickets (
    id               uuid PRIMARY KEY,
    ticket_no        text NOT NULL UNIQUE,
    order_id         uuid NOT NULL,
    ticket_type_id   smallint NOT NULL,
    -- Position in the order: 1, 2, 3. Makes it impossible to issue the same ticket twice.
    sequence_no      integer NOT NULL CHECK (sequence_no > 0),
    unit_price_minor bigint NOT NULL CHECK (unit_price_minor > 0),
    -- Nothing can use or cancel a ticket yet. A later migration would add those states.
    status           text NOT NULL CHECK (status = 'VALID'),
    -- Readable on purpose: the customer must get the same admission code on every visit.
    admission_token  text NOT NULL UNIQUE CHECK (length(admission_token) = 43),
    issued_at        timestamptz(3) NOT NULL,
    UNIQUE (order_id, sequence_no),
    FOREIGN KEY (order_id, ticket_type_id) REFERENCES order_items
);

-- Permissions already stop the app login. This also stops the owner login from changing tickets.
CREATE FUNCTION reject_issued_ticket_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Issued tickets cannot be changed or removed';
END $$;

CREATE TRIGGER issued_tickets_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON issued_tickets
    FOR EACH STATEMENT EXECUTE FUNCTION reject_issued_ticket_change();

GRANT SELECT, INSERT ON issued_tickets TO ticket_app;

-- migrate:down
DROP TABLE issued_tickets;
DROP FUNCTION reject_issued_ticket_change;
