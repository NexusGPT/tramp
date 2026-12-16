-- Reversal of 0002_service_records.sql: drops every object it created and every column it added.
-- DESTRUCTIVE on a database holding data: device registrations, tap tokens, lockouts, files kept in the
-- database, and the added columns' values are lost. Throwaway copies only, or after an approved export.

DROP TABLE stored_file;
DROP TABLE sign_in_lockout;
DROP TABLE tap_token;
DROP TABLE device_registration;

ALTER TABLE payment_order DROP CONSTRAINT payment_order_id_end_to_end_check;

DROP INDEX pair_candidate_group_idx;
ALTER TABLE pair
  DROP CONSTRAINT pair_movement_document_key,
  DROP COLUMN candidate_group;

ALTER TABLE movement
  DROP COLUMN execution_date,
  DROP COLUMN bank_transaction_code,
  DROP COLUMN free_text,
  DROP COLUMN structured_reference;

ALTER TABLE connection
  DROP CONSTRAINT connection_bank_fields_check,
  DROP CONSTRAINT connection_mailbox_fields_check,
  DROP COLUMN bank_account_iban,
  DROP COLUMN shared_mailbox_user_id,
  DROP COLUMN nexus_credential_id;

ALTER TABLE entity DROP COLUMN sheet_language;
