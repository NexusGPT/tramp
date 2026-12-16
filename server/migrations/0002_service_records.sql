-- 0002_service_records: the contract's second pass (docs/CONTRACT-DELTAS.md 1, 2, 5, 8, 12, 19, 20).
-- Reversal: 0002_service_records.down.sql. ADDITIVE: every new column on an existing table is nullable or has a
-- default, so rows written before it stay valid and existing writers keep working. Names: snake_case of the
-- contract's fields (contracts/src/stores.ts, contracts/src/service-records.ts).

-- ---------- entity: the language of the expected-document sheet (per entity, default French) ----------
ALTER TABLE entity
  ADD COLUMN sheet_language text NOT NULL DEFAULT 'fr' CHECK (sheet_language IN ('fr', 'nl', 'en'));

-- ---------- connection: each mailbox and bank link names its own platform credential, never a fallback ----------
ALTER TABLE connection
  ADD COLUMN nexus_credential_id    text CHECK (char_length(nexus_credential_id) BETWEEN 1 AND 200),
  ADD COLUMN shared_mailbox_user_id text CHECK (char_length(shared_mailbox_user_id) >= 1),
  ADD COLUMN bank_account_iban      text,
  ADD CONSTRAINT connection_mailbox_fields_check CHECK (kind = 'mailbox' OR shared_mailbox_user_id IS NULL),
  ADD CONSTRAINT connection_bank_fields_check CHECK (kind = 'bank' OR bank_account_iban IS NULL);

-- ---------- movement: the parts the matching rules read apart ----------
ALTER TABLE movement
  ADD COLUMN structured_reference  text CHECK (structured_reference ~ '^[0-9]{12}$'),
  ADD COLUMN free_text             text CHECK (char_length(free_text) >= 1),
  ADD COLUMN bank_transaction_code text CHECK (char_length(bank_transaction_code) >= 1),
  ADD COLUMN execution_date        date;

-- ---------- pair: a candidate of several documents; one pair per (movement, document) ----------
-- A rejected (movement, document) is kept and never proposed again (contracts/src/matching-run.ts), so a second
-- row for the same two records is always a writer's defect.
ALTER TABLE pair
  ADD COLUMN candidate_group text CHECK (candidate_group ~ '^grp_[0-9a-z]{6,40}$'),
  ADD CONSTRAINT pair_movement_document_key UNIQUE (movement_id, document_id);
CREATE INDEX pair_candidate_group_idx ON pair (candidate_group) WHERE candidate_group IS NOT NULL;

-- ---------- payment_order: its id is SEPA's end-to-end id, 35 characters at most ----------
ALTER TABLE payment_order
  ADD CONSTRAINT payment_order_id_end_to_end_check CHECK (char_length(id) <= 35);

-- ---------- device_registration (PUT /v1/devices) ----------
-- One row per person and phone; a second register replaces the token. A push token belongs to ONE person.
CREATE TABLE device_registration (
  person_id     text NOT NULL REFERENCES person (id) ON DELETE CASCADE,
  device_id     text NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 100),
  push_token    text NOT NULL CHECK (push_token ~ '^[0-9a-f]{32,200}$'),
  platform      text NOT NULL CHECK (platform = 'ios'),
  environment   text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  registered_at timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (person_id, device_id),
  CONSTRAINT device_registration_push_token_key UNIQUE (push_token)
);

-- ---------- tap_token: the one-use code of a supplier-request draft (C17) ----------
-- Only the SHA-256 of the token is stored. A send sets used_at in its own transaction; a used token is refused.
CREATE TABLE tap_token (
  token_sha256 text PRIMARY KEY CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  person_id    text NOT NULL REFERENCES person (id) ON DELETE CASCADE,
  movement_id  text NOT NULL REFERENCES movement (id),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX tap_token_person_idx ON tap_token (person_id);

-- ---------- sign_in_lockout: wrong sign-in codes per address (C13, C14) ----------
CREATE TABLE sign_in_lockout (
  email         text PRIMARY KEY CHECK (email = lower(email) AND char_length(email) >= 3),
  wrong_codes   integer NOT NULL DEFAULT 0 CHECK (wrong_codes >= 0),
  last_wrong_at timestamptz,
  locked_until  timestamptz
);

-- ---------- stored_file: the files of TRAMP_FILES_MODE=postgres ----------
CREATE TABLE stored_file (
  key          text PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 512),
  content_type text NOT NULL CHECK (char_length(content_type) >= 1),
  bytes        bytea NOT NULL,
  size_bytes   bigint NOT NULL,
  stored_at    timestamptz NOT NULL,
  CHECK (size_bytes = octet_length(bytes))
);
