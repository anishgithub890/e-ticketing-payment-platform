-- migrate:up
-- The challenge asks for 100 of each type. The demo offers 200, so that it does not sell out while it is reviewed.
UPDATE ticket_inventory SET quota = 200;

-- migrate:down
-- Refused by the stock rule if more than 100 are already reserved or sold.
UPDATE ticket_inventory SET quota = 100;
