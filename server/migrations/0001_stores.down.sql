-- Reversal of 0001_stores.sql: drops every object it created, children before parents.
-- DESTRUCTIVE on a database holding data: every row of these tables is lost. Run only on a throwaway copy,
-- or after an approved export. No CASCADE: an object another migration added on top makes this fail loudly.

DROP TABLE verification;
DROP TABLE account;
DROP TABLE session;
DROP TABLE "user";

DROP TRIGGER payment_order_fill_entity_id ON payment_order;
DROP TRIGGER approval_fill_entity_id ON approval;
DROP TRIGGER request_fill_entity_id ON request;
DROP TRIGGER pair_fill_entity_id ON pair;
DROP FUNCTION fill_entity_id_from_parent();

DROP TRIGGER event_log_no_update_delete ON event_log;
DROP FUNCTION event_log_append_only();
DROP TABLE event_log;

DROP TABLE payment_order;
DROP TABLE approval;
DROP TABLE bill;
DROP TABLE supplier;
DROP TABLE duplicate;
DROP TABLE request;
DROP TABLE open_item;
DROP TABLE pair;
DROP TABLE document;
DROP TABLE movement;
DROP TABLE connection;
DROP TABLE person_entity;
DROP TABLE person;
DROP TABLE entity;
DROP TABLE organisation;
