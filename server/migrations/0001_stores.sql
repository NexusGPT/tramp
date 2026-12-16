-- 0001_stores: the 15 stores of docs/DATA-MAP.md, the person-entity link, and the sign-in tables.
-- Reversal: 0001_stores.down.sql. Greenfield: every statement creates a new object; nothing existing is altered.
-- Names and columns: docs/CONTRACT.md "## Stores and columns" and contracts/src/stores.ts (field name in snake_case).
-- Money field x = x_cents bigint (>= 0) + x_currency text ('EUR' only). Instants = timestamptz. Calendar dates = date.
-- Enum values = the schema's literal strings, guarded by CHECK.
-- entity_id on a child table (pair, request, approval, payment_order) is filled from its parent by a trigger
-- when the writer leaves it out, and a composite foreign key keeps it equal to the parent's entity.

-- ---------- 1. organisation ----------
CREATE TABLE organisation (
  id                   text PRIMARY KEY CHECK (id ~ '^org_[0-9a-z]{6,40}$'),
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  has_subsidiaries     boolean NOT NULL,
  entity_word_singular text NOT NULL DEFAULT 'Company' CHECK (char_length(entity_word_singular) BETWEEN 1 AND 40),
  entity_word_plural   text NOT NULL DEFAULT 'Companies' CHECK (char_length(entity_word_plural) BETWEEN 1 AND 40),
  created_at           timestamptz NOT NULL
);

-- ---------- 2. entity ----------
CREATE TABLE entity (
  id                         text PRIMARY KEY CHECK (id ~ '^ent_[0-9a-z]{6,40}$'),
  organisation_id            text NOT NULL REFERENCES organisation (id),
  name                       text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  mailbox                    text,
  bank_accounts              jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(bank_accounts) = 'array'),
  approval_threshold_cents   bigint NOT NULL DEFAULT 50000 CHECK (approval_threshold_cents >= 0),
  approval_threshold_currency text NOT NULL DEFAULT 'EUR' CHECK (approval_threshold_currency = 'EUR'),
  chase_remind_every_days    integer NOT NULL DEFAULT 5 CHECK (chase_remind_every_days BETWEEN 1 AND 60),
  chase_hand_over_after_days integer NOT NULL DEFAULT 14 CHECK (chase_hand_over_after_days BETWEEN 1 AND 120),
  created_at                 timestamptz NOT NULL,
  UNIQUE (id, organisation_id)
);
CREATE INDEX entity_organisation_idx ON entity (organisation_id);

-- ---------- 3. person + person_entity ----------
-- access = role + whole_organisation + person_entity rows. A finance lead or an accountant always has the
-- whole organisation (contract type Access); a member with whole_organisation = false has >= 1 link row
-- (enforced by the writer: a deferred count check would block the two-step insert).
CREATE TABLE person (
  id                 text PRIMARY KEY CHECK (id ~ '^per_[0-9a-z]{6,40}$'),
  organisation_id    text NOT NULL REFERENCES organisation (id),
  name               text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  email              text NOT NULL,
  status             text NOT NULL CHECK (status IN ('invited', 'active', 'removed')),
  role               text NOT NULL CHECK (role IN ('member', 'finance_lead', 'accountant')),
  whole_organisation boolean NOT NULL,
  job_title          text CHECK (char_length(job_title) <= 80),
  created_at         timestamptz NOT NULL,
  CHECK (role = 'member' OR whole_organisation),
  UNIQUE (id, organisation_id)
);
CREATE UNIQUE INDEX person_organisation_email_key ON person (organisation_id, lower(email));

-- organisation_id is carried so both foreign keys prove the person and the entity share one organisation.
CREATE TABLE person_entity (
  person_id       text NOT NULL,
  entity_id       text NOT NULL,
  organisation_id text NOT NULL,
  PRIMARY KEY (person_id, entity_id),
  FOREIGN KEY (person_id, organisation_id) REFERENCES person (id, organisation_id) ON DELETE CASCADE,
  FOREIGN KEY (entity_id, organisation_id) REFERENCES entity (id, organisation_id)
);
CREATE INDEX person_entity_entity_idx ON person_entity (entity_id);

-- ---------- 4. connection ----------
CREATE TABLE connection (
  id              text PRIMARY KEY CHECK (id ~ '^con_[0-9a-z]{6,40}$'),
  entity_id       text NOT NULL REFERENCES entity (id),
  kind            text NOT NULL CHECK (kind IN ('bank', 'mailbox')),
  provider        text NOT NULL CHECK (provider IN ('belfius', 'bnp_paribas_fortis', 'kbc', 'ing', 'gmail', 'outlook')),
  state           text NOT NULL CHECK (state IN ('connected', 'ends_soon', 'expired', 'not_connected', 'not_available')),
  access_ends_on  date,
  last_read_at    timestamptz,
  label           text NOT NULL
);
CREATE INDEX connection_entity_idx ON connection (entity_id);

-- ---------- 5. movement ----------
CREATE TABLE movement (
  id                text PRIMARY KEY CHECK (id ~ '^mv_[0-9a-z]{6,40}$'),
  entity_id         text NOT NULL REFERENCES entity (id),
  bank_account_iban text NOT NULL,
  date              date NOT NULL,
  time              text CHECK (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  direction         text NOT NULL CHECK (direction IN ('out', 'in')),
  amount_cents      bigint NOT NULL CHECK (amount_cents >= 0),
  amount_currency   text NOT NULL DEFAULT 'EUR' CHECK (amount_currency = 'EUR'),
  counterparty      text NOT NULL CHECK (char_length(counterparty) >= 1),
  counterparty_iban text,
  reference         text,
  bank_id           text NOT NULL CHECK (char_length(bank_id) >= 1),
  UNIQUE (bank_account_iban, bank_id),
  UNIQUE (id, entity_id)
);
CREATE INDEX movement_entity_date_idx ON movement (entity_id, date);

-- ---------- 6. document ----------
CREATE TABLE document (
  id           text PRIMARY KEY CHECK (id ~ '^doc_[0-9a-z]{6,40}$'),
  entity_id    text NOT NULL REFERENCES entity (id),
  file_key     text NOT NULL CHECK (char_length(file_key) >= 1),
  file_name    text NOT NULL CHECK (char_length(file_name) >= 1),
  content_type text NOT NULL CHECK (char_length(content_type) >= 1),
  source       text NOT NULL CHECK (source IN ('photo', 'mailbox', 'upload')),
  read         jsonb CHECK (read IS NULL OR jsonb_typeof(read) = 'object'),
  created_by   text REFERENCES person (id),
  created_at   timestamptz NOT NULL,
  UNIQUE (id, entity_id)
);
CREATE INDEX document_entity_idx ON document (entity_id);

-- ---------- 7. pair ----------
CREATE TABLE pair (
  id           text PRIMARY KEY CHECK (id ~ '^pair_[0-9a-z]{6,40}$'),
  entity_id    text NOT NULL,
  movement_id  text NOT NULL,
  document_id  text NOT NULL,
  rule         text NOT NULL CHECK (char_length(rule) >= 1),
  state        text NOT NULL CHECK (state IN ('sure', 'uncertain', 'confirmed', 'rejected')),
  confirmed_by text REFERENCES person (id),
  confirmed_at timestamptz,
  created_at   timestamptz NOT NULL,
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (movement_id, entity_id) REFERENCES movement (id, entity_id),
  FOREIGN KEY (document_id, entity_id) REFERENCES document (id, entity_id),
  -- confirmedBy exists exactly when a person confirmed or rejected (contract Pair union)
  CHECK (
    (state IN ('sure', 'uncertain') AND confirmed_by IS NULL AND confirmed_at IS NULL)
    OR (state IN ('confirmed', 'rejected') AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
  )
);
CREATE INDEX pair_entity_idx ON pair (entity_id);
CREATE INDEX pair_movement_idx ON pair (movement_id, state);
CREATE INDEX pair_document_idx ON pair (document_id);

-- ---------- 8. open_item ----------
CREATE TABLE open_item (
  id                text PRIMARY KEY CHECK (id ~ '^oi_[0-9a-z]{6,40}$'),
  entity_id         text NOT NULL,
  movement_id       text NOT NULL,
  state             text NOT NULL CHECK (state IN ('waiting', 'late', 'handed_over', 'reason_pending', 'closed')),
  opened_on         date NOT NULL,
  asked_date        date,
  reminders_sent    integer NOT NULL DEFAULT 0 CHECK (reminders_sent >= 0),
  last_reminded_on  date,
  handed_over_on    date,
  reason_code       text CHECK (reason_code IN ('no_document_exists', 'lost', 'bank_fee', 'own_transfer', 'other')),
  reason_note       text CHECK (char_length(reason_note) <= 500),
  reason_set_by     text REFERENCES person (id),
  reason_set_at     timestamptz,
  reason_decision   text CHECK (reason_decision IN ('approved', 'rejected')),
  reason_decided_by text REFERENCES person (id),
  reason_decided_at timestamptz,
  closed_at         timestamptz,
  closed_by         text CHECK (closed_by IN ('match', 'reason')),
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (movement_id, entity_id) REFERENCES movement (id, entity_id),
  -- one open item per movement: a second one would count the movement twice in "Waiting"
  UNIQUE (movement_id),
  UNIQUE (id, entity_id),
  -- reason is one nullable record: no reason field without its code and time
  CHECK (reason_code IS NOT NULL OR (reason_note IS NULL AND reason_set_by IS NULL AND reason_set_at IS NULL
         AND reason_decision IS NULL AND reason_decided_by IS NULL AND reason_decided_at IS NULL)),
  CHECK ((reason_code IS NULL) = (reason_set_at IS NULL))
);
CREATE INDEX open_item_entity_state_idx ON open_item (entity_id, state);

-- ---------- 9. request ----------
CREATE TABLE request (
  id                  text PRIMARY KEY CHECK (id ~ '^req_[0-9a-z]{6,40}$'),
  entity_id           text NOT NULL,
  open_item_id        text NOT NULL,
  supplier_email      text NOT NULL,
  from_mailbox        text NOT NULL,
  subject             text NOT NULL CHECK (char_length(subject) >= 1),
  body                text NOT NULL CHECK (char_length(body) >= 1),
  attachment_file_key text NOT NULL CHECK (char_length(attachment_file_key) >= 1),
  sent_by             text NOT NULL REFERENCES person (id),
  sent_at             timestamptz NOT NULL,
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (open_item_id, entity_id) REFERENCES open_item (id, entity_id)
);
CREATE INDEX request_entity_idx ON request (entity_id);
CREATE INDEX request_open_item_idx ON request (open_item_id);

-- ---------- 10. duplicate ----------
CREATE TABLE duplicate (
  id                 text PRIMARY KEY CHECK (id ~ '^dup_[0-9a-z]{6,40}$'),
  entity_id          text NOT NULL,
  first_movement_id  text NOT NULL,
  second_movement_id text NOT NULL,
  shared_fields      text[] NOT NULL CHECK (cardinality(shared_fields) >= 2
                       AND shared_fields <@ ARRAY['supplier', 'amount', 'reference', 'iban']::text[]),
  verdict            text CHECK (verdict IN ('double_payment', 'two_purchases')),
  refund_to_ask      boolean NOT NULL DEFAULT false,
  decided_by         text REFERENCES person (id),
  decided_at         timestamptz,
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (first_movement_id, entity_id) REFERENCES movement (id, entity_id),
  FOREIGN KEY (second_movement_id, entity_id) REFERENCES movement (id, entity_id),
  CHECK (first_movement_id <> second_movement_id),
  CHECK (NOT refund_to_ask OR verdict = 'double_payment')
);
CREATE INDEX duplicate_entity_idx ON duplicate (entity_id);
CREATE INDEX duplicate_first_movement_idx ON duplicate (first_movement_id);
CREATE INDEX duplicate_second_movement_idx ON duplicate (second_movement_id);

-- ---------- 11. supplier (belongs to the organisation, not one entity) ----------
CREATE TABLE supplier (
  id              text PRIMARY KEY CHECK (id ~ '^sup_[0-9a-z]{6,40}$'),
  organisation_id text NOT NULL REFERENCES organisation (id),
  name            text NOT NULL CHECK (char_length(name) >= 1),
  email           text,
  email_domains   text[] NOT NULL DEFAULT '{}',
  known_ibans     text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX supplier_organisation_idx ON supplier (organisation_id);

-- ---------- 12. bill ----------
CREATE TABLE bill (
  id           text PRIMARY KEY CHECK (id ~ '^bill_[0-9a-z]{6,40}$'),
  entity_id    text NOT NULL REFERENCES entity (id),
  supplier_id  text NOT NULL REFERENCES supplier (id),
  number       text NOT NULL CHECK (char_length(number) >= 1),
  total_cents  bigint NOT NULL CHECK (total_cents >= 0),
  total_currency text NOT NULL DEFAULT 'EUR' CHECK (total_currency = 'EUR'),
  vat_cents    bigint CHECK (vat_cents >= 0),
  vat_currency text CHECK (vat_currency = 'EUR'),
  issued_on    date,
  due_on       date NOT NULL,
  iban         text NOT NULL,
  reference    text,
  file_key     text NOT NULL CHECK (char_length(file_key) >= 1),
  source       text NOT NULL CHECK (source IN ('photo', 'mailbox', 'upload')),
  stage        text NOT NULL CHECK (stage IN ('to_check', 'to_approve', 'to_pay', 'paid', 'rejected')),
  created_by   text REFERENCES person (id),
  created_at   timestamptz NOT NULL,
  CHECK ((vat_cents IS NULL) = (vat_currency IS NULL)),
  UNIQUE (id, entity_id)
);
CREATE INDEX bill_entity_stage_idx ON bill (entity_id, stage);
CREATE INDEX bill_supplier_idx ON bill (supplier_id);

-- ---------- 13. approval ----------
CREATE TABLE approval (
  id             text PRIMARY KEY CHECK (id ~ '^apr_[0-9a-z]{6,40}$'),
  entity_id      text NOT NULL,
  bill_id        text NOT NULL,
  person_id      text NOT NULL REFERENCES person (id),
  step           smallint NOT NULL CHECK (step IN (1, 2)),
  verdict        text NOT NULL CHECK (verdict IN ('approved', 'rejected')),
  reason         text CHECK (char_length(reason) <= 500),
  warnings_shown text[] NOT NULL DEFAULT '{}' CHECK (warnings_shown <@ ARRAY['new_bank_account', 'repeated_bill']::text[]),
  at             timestamptz NOT NULL,
  reset          boolean NOT NULL DEFAULT false,
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (bill_id, entity_id) REFERENCES bill (id, entity_id),
  CHECK (verdict = 'approved' OR reason IS NOT NULL)
);
CREATE INDEX approval_entity_idx ON approval (entity_id);
CREATE INDEX approval_bill_idx ON approval (bill_id);

-- ---------- 14. payment_order ----------
CREATE TABLE payment_order (
  id              text PRIMARY KEY CHECK (id ~ '^po_[0-9a-z]{6,40}$'),
  entity_id       text NOT NULL,
  bill_id         text NOT NULL,
  from_iban       text NOT NULL,
  to_iban         text NOT NULL,
  reference       text NOT NULL CHECK (char_length(reference) >= 1),
  amount_cents    bigint NOT NULL CHECK (amount_cents >= 0),
  amount_currency text NOT NULL DEFAULT 'EUR' CHECK (amount_currency = 'EUR'),
  state           text NOT NULL CHECK (state IN ('handed_to_bank_app', 'seen_on_bank', 'refused_by_bank')),
  bank_link       text,
  movement_id     text,
  created_by      text NOT NULL REFERENCES person (id),
  created_at      timestamptz NOT NULL,
  FOREIGN KEY (entity_id) REFERENCES entity (id),
  FOREIGN KEY (bill_id, entity_id) REFERENCES bill (id, entity_id),
  FOREIGN KEY (movement_id, entity_id) REFERENCES movement (id, entity_id),
  -- one bill makes at most one payment order (DATA-MAP rule; a second concurrent Pay gets 23505)
  CONSTRAINT payment_order_bill_id_key UNIQUE (bill_id)
);
CREATE INDEX payment_order_entity_idx ON payment_order (entity_id);
CREATE INDEX payment_order_movement_idx ON payment_order (movement_id);

-- ---------- 15. event_log (append-only) ----------
CREATE TABLE event_log (
  id              text PRIMARY KEY CHECK (id ~ '^evt_[0-9a-z]{6,40}$'),
  organisation_id text NOT NULL REFERENCES organisation (id),
  person_id       text REFERENCES person (id),
  action          text NOT NULL CHECK (char_length(action) >= 1),
  record_id       text NOT NULL CHECK (char_length(record_id) >= 1),
  at              timestamptz NOT NULL,
  detail          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object')
);
CREATE INDEX event_log_organisation_at_idx ON event_log (organisation_id, at);
CREATE INDEX event_log_record_idx ON event_log (record_id);

CREATE FUNCTION event_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'event_log is append-only: % refused', TG_OP USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER event_log_no_update_delete
  BEFORE UPDATE OR DELETE ON event_log
  FOR EACH ROW EXECUTE FUNCTION event_log_append_only();

-- ---------- entity_id of child tables, filled from the parent when the writer leaves it out ----------
CREATE FUNCTION fill_entity_id_from_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_id IS NULL THEN
    IF TG_TABLE_NAME = 'pair' THEN
      SELECT entity_id INTO NEW.entity_id FROM movement WHERE id = NEW.movement_id;
    ELSIF TG_TABLE_NAME = 'request' THEN
      SELECT entity_id INTO NEW.entity_id FROM open_item WHERE id = NEW.open_item_id;
    ELSIF TG_TABLE_NAME IN ('approval', 'payment_order') THEN
      SELECT entity_id INTO NEW.entity_id FROM bill WHERE id = NEW.bill_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pair_fill_entity_id BEFORE INSERT OR UPDATE ON pair
  FOR EACH ROW EXECUTE FUNCTION fill_entity_id_from_parent();
CREATE TRIGGER request_fill_entity_id BEFORE INSERT OR UPDATE ON request
  FOR EACH ROW EXECUTE FUNCTION fill_entity_id_from_parent();
CREATE TRIGGER approval_fill_entity_id BEFORE INSERT OR UPDATE ON approval
  FOR EACH ROW EXECUTE FUNCTION fill_entity_id_from_parent();
CREATE TRIGGER payment_order_fill_entity_id BEFORE INSERT OR UPDATE ON payment_order
  FOR EACH ROW EXECUTE FUNCTION fill_entity_id_from_parent();

-- ---------- sign-in tables (Better Auth 1.7.30 defaults: user, session, account, verification) ----------
-- Not part of the contract (docs/CONTRACT.md "## Stores and columns", last line). The statements below are
-- VERBATIM the SQL Better Auth's own getMigrations().compileMigrations() produced for Postgres with the
-- emailOTP and bearer plugins on an empty database; table and column names are the library's defaults.
-- A person is linked to a sign-in user by email. migrations/checks/verify.ts re-asks Better Auth: it must
-- find nothing to create or add.
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");
