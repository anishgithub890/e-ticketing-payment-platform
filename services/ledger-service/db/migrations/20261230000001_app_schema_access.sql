-- migrate:up
-- The app login may use the schema but never create or alter objects in it.
-- Each later migration grants access to its own tables explicitly.
GRANT USAGE ON SCHEMA public TO ledger_app;

-- migrate:down
REVOKE USAGE ON SCHEMA public FROM ledger_app;
