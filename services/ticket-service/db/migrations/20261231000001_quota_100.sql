-- migrate:up
-- Back to the 100 of each type that the challenge asks for.
-- Never below what is already reserved or sold, so the deployment cannot fail on a busy day.
UPDATE ticket_inventory SET quota = GREATEST(100, reserved + sold);

-- migrate:down
UPDATE ticket_inventory SET quota = 200;
