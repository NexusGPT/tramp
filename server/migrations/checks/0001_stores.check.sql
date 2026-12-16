-- Behaviour check of 0001_stores on a throwaway database: every row printed must read `ok|t`.
-- Runs inside one transaction and rolls back, so it leaves no row behind.
-- Run by migrations/checks/verify.ts, or alone: psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -f server/migrations/checks/0001_stores.check.sql
-- Invented data only; the IBANs fail the mod-97 check (docs/DIGEST.md trap 2).
BEGIN;

CREATE TEMP TABLE result (name text, ok boolean) ON COMMIT DROP;

-- expect_error(sql, sqlstate): true when the statement fails with that SQLSTATE
CREATE FUNCTION pg_temp.expect_error(stmt text, state text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RETURN false;
EXCEPTION WHEN others THEN
  RETURN SQLSTATE = state;
END $$;

INSERT INTO organisation VALUES ('org_aaaaaa', 'Group A', true, 'Centre', 'Centres', '2026-11-17T09:00:00+01:00');
INSERT INTO organisation VALUES ('org_bbbbbb', 'Group B', false, 'Company', 'Companies', '2026-11-17T09:00:00+01:00');
INSERT INTO entity (id, organisation_id, name, created_at) VALUES
  ('ent_aurore', 'org_aaaaaa', 'Aurore', '2026-11-17T09:00:00+01:00'),
  ('ent_lumen1', 'org_aaaaaa', 'Lumen', '2026-11-17T09:00:00+01:00'),
  ('ent_other1', 'org_bbbbbb', 'Other', '2026-11-17T09:00:00+01:00');
INSERT INTO person VALUES
  ('per_camille', 'org_aaaaaa', 'Camille', 'camille@example.test', 'active', 'member', false, NULL, '2026-11-17T09:00:00+01:00'),
  ('per_marc01', 'org_aaaaaa', 'Marc', 'marc@example.test', 'active', 'finance_lead', true, NULL, '2026-11-17T09:00:00+01:00');
INSERT INTO person_entity VALUES ('per_camille', 'ent_aurore', 'org_aaaaaa');
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES
  ('mv_garage1', 'ent_aurore', 'BE71 0961 2345 6760', '2026-10-17', 'out', 173140, 'Garage Nordique', 'b1'),
  ('mv_print01', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-03', 'out', 24000, 'Lumiere Print', 'b2'),
  ('mv_print02', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-04', 'out', 24000, 'Lumiere Print', 'b3'),
  ('mv_lumen01', 'ent_lumen1', 'BE62 5100 0754 7060', '2026-11-05', 'out', 1000, 'Shop', 'b1');
INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at) VALUES
  ('doc_garage1', 'ent_aurore', 'k1', 'g.jpg', 'image/jpeg', 'photo', '2026-11-17T09:00:00+01:00');
INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES
  ('oi_garage1', 'ent_aurore', 'mv_garage1', 'late', '2026-10-17');
INSERT INTO supplier (id, organisation_id, name) VALUES ('sup_delvaux', 'org_aaaaaa', 'Delvaux');
INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, due_on, iban, file_key, source, stage, created_by, created_at) VALUES
  ('bill_delvaux1', 'ent_aurore', 'sup_delvaux', 'F-1', 61200, '2026-12-01', 'BE62 5100 0754 7060', 'k2', 'photo', 'to_approve', 'per_camille', '2026-11-17T09:00:00+01:00');
INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields) VALUES
  ('dup_print01', 'ent_aurore', 'mv_print01', 'mv_print02', ARRAY['supplier', 'amount']);

-- children written WITHOUT entity_id: the trigger fills it from the parent
INSERT INTO pair (id, movement_id, document_id, rule, state, created_at) VALUES
  ('pair_garage1', 'mv_garage1', 'doc_garage1', 'amount, supplier, date and reference agree', 'uncertain', '2026-11-17T09:00:00+01:00');
INSERT INTO request (id, open_item_id, supplier_email, from_mailbox, subject, body, attachment_file_key, sent_by, sent_at) VALUES
  ('req_garage1', 'oi_garage1', 'invoices@garage.example.test', 'aurore@example.test', 'Invoice', 'Please send', 'k3', 'per_camille', '2026-11-17T09:00:00+01:00');
INSERT INTO approval (id, bill_id, person_id, step, verdict, at) VALUES
  ('apr_delvaux1', 'bill_delvaux1', 'per_marc01', 1, 'approved', '2026-11-17T09:00:00+01:00');
INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at) VALUES
  ('po_delvaux1', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', '+++090/1122/33417+++', 61200, 'handed_to_bank_app', 'per_marc01', '2026-11-17T09:00:00+01:00');
INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at) VALUES
  ('evt_000001', 'org_aaaaaa', 'per_marc01', 'createPaymentOrder', 'po_delvaux1', '2026-11-17T09:00:00+01:00');

INSERT INTO result VALUES
  ('trigger fills entity_id on pair, request, approval, payment_order',
   (SELECT bool_and(e = 'ent_aurore') FROM (
      SELECT entity_id FROM pair UNION ALL SELECT entity_id FROM request
      UNION ALL SELECT entity_id FROM approval UNION ALL SELECT entity_id FROM payment_order) t(e))),
  ('unique (bill_id) on payment_order: a second order for one bill is refused',
   pg_temp.expect_error($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at)
     VALUES ('po_delvaux2', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 61200, 'handed_to_bank_app', 'per_marc01', now())$$, '23505')),
  ('event_log refuses UPDATE',
   pg_temp.expect_error($$UPDATE event_log SET action = 'x'$$, '23001')),
  ('event_log refuses DELETE',
   pg_temp.expect_error($$DELETE FROM event_log$$, '23001')),
  ('a person cannot be linked to an entity of another organisation',
   pg_temp.expect_error($$INSERT INTO person_entity VALUES ('per_camille', 'ent_other1', 'org_aaaaaa')$$, '23503')),
  ('a finance lead with named entities only is refused',
   pg_temp.expect_error($$INSERT INTO person VALUES ('per_bad001', 'org_aaaaaa', 'X', 'x@example.test', 'active', 'finance_lead', false, NULL, now())$$, '23514')),
  ('a pair across two entities is refused (movement of Lumen, document of Aurore)',
   pg_temp.expect_error($$INSERT INTO pair (id, movement_id, document_id, rule, state, created_at) VALUES ('pair_bad001', 'mv_lumen01', 'doc_garage1', 'r', 'sure', now())$$, '23503')),
  ('a confirmed pair without a person is refused',
   pg_temp.expect_error($$INSERT INTO pair (id, movement_id, document_id, rule, state, created_at) VALUES ('pair_bad002', 'mv_garage1', 'doc_garage1', 'r', 'confirmed', now())$$, '23514')),
  ('a wrong id prefix is refused',
   pg_temp.expect_error($$INSERT INTO supplier (id, organisation_id, name) VALUES ('mv_abcdef', 'org_aaaaaa', 'X')$$, '23514')),
  ('a negative amount is refused',
   pg_temp.expect_error($$INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES ('mv_neg001', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-01', 'out', -1, 'X', 'b9')$$, '23514')),
  ('a currency outside the list is refused',
   pg_temp.expect_error($$INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, bank_id) VALUES ('mv_usd001', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-01', 'out', 1, 'XXX', 'X', 'b8')$$, '23514')),
  ('the same bank movement read twice is refused',
   pg_temp.expect_error($$INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES ('mv_again01', 'ent_aurore', 'BE71 0961 2345 6760', '2026-10-17', 'out', 173140, 'Garage Nordique', 'b1')$$, '23505')),
  ('a second open item for one movement is refused',
   pg_temp.expect_error($$INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ('oi_again01', 'ent_aurore', 'mv_garage1', 'waiting', '2026-10-17')$$, '23505')),
  ('an unknown enum value is refused',
   pg_temp.expect_error($$INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at) VALUES ('doc_bad001', 'ent_aurore', 'k', 'f', 'c', 'fax', now())$$, '23514'));

-- the contract's "Waiting" query (docs/CONTRACT.md "## Shared numbers" 1) runs as written:
-- oi_garage1 is hidden by its uncertain pair, which shows as a pair row; dup_print01 counts once; the bill counts.
INSERT INTO result
SELECT 'contract Waiting query runs and returns pair + paid_twice + bill (3 rows, 258340 cents)',
       count(*) = 3 AND sum(cents) = 173140 + 24000 + 61200
FROM (
SELECT 'document' AS kind, o.entity_id, m.id AS record_id, m.amount_cents AS cents, (o.state = 'late') AS late, m.date AS paid_on
FROM open_item o JOIN movement m ON m.id = o.movement_id
WHERE o.entity_id = ANY(ARRAY['ent_aurore'])
  AND (o.state IN ('waiting','late') OR (true AND o.state IN ('handed_over','reason_pending')))
  AND NOT EXISTS (SELECT 1 FROM duplicate d WHERE d.verdict IS NULL AND d.second_movement_id = o.movement_id)
  AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = o.movement_id AND p.state = 'uncertain')
UNION ALL
SELECT 'paid_twice', d.entity_id, d.id, m.amount_cents, false, m.date
FROM duplicate d JOIN movement m ON m.id = d.second_movement_id
WHERE d.entity_id = ANY(ARRAY['ent_aurore']) AND d.verdict IS NULL
UNION ALL
SELECT 'pair', m.entity_id, p.id, m.amount_cents, false, m.date
FROM pair p JOIN movement m ON m.id = p.movement_id
WHERE m.entity_id = ANY(ARRAY['ent_aurore']) AND p.state = 'uncertain'
UNION ALL
SELECT 'bill', b.entity_id, b.id, b.total_cents, false, NULL
FROM bill b
WHERE b.entity_id = ANY(ARRAY['ent_aurore']) AND b.stage = 'to_approve'
) w;

-- the contract's "Matched share" query (2) runs as written: November, Aurore: 2 out movements, 0 matched
INSERT INTO result
SELECT 'contract Matched query runs (Aurore, Nov 2026: total 2, matched 0)', total = 2 AND matched = 0
FROM (
SELECT count(*) AS total,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed'))
                           OR EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id AND o.state = 'closed')) AS matched
FROM movement m
WHERE m.entity_id = ANY(ARRAY['ent_aurore']) AND m.direction = 'out' AND m.date >= DATE '2026-11-01' AND m.date < DATE '2026-12-01'
) q;

-- the columns the journey checks read (journeys/README.md) exist
INSERT INTO result
SELECT 'journey columns exist (' || count(*) || ' of 28)', count(*) = 28
FROM information_schema.columns
WHERE table_schema = 'public' AND (table_name, column_name) IN (
  ('movement','id'),('movement','counterparty'),('movement','date'),('person','id'),('person','name'),
  ('document','id'),('document','source'),('pair','movement_id'),('pair','document_id'),('pair','confirmed_by'),
  ('open_item','id'),('open_item','movement_id'),('open_item','state'),('open_item','asked_date'),
  ('request','open_item_id'),('request','supplier_email'),('request','sent_by'),('request','sent_at'),
  ('supplier','id'),('supplier','name'),('bill','id'),('bill','supplier_id'),
  ('approval','bill_id'),('approval','person_id'),('approval','step'),('approval','verdict'),
  ('payment_order','bill_id'),('payment_order','state'));

SELECT name, ok FROM result;
ROLLBACK;
