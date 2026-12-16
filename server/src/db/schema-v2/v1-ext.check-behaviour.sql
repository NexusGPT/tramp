-- ---------- version 1 rows, written by version 1's writers (no version 2 column named) ----------
INSERT INTO organisation VALUES ('org_aaaaaa', 'Group A', true, 'Centre', 'Centres', '2026-11-17T09:00:00+01:00');
INSERT INTO organisation VALUES ('org_bbbbbb', 'Group B', false, 'Company', 'Companies', '2026-11-17T09:00:00+01:00');
INSERT INTO entity (id, organisation_id, name, created_at) VALUES
  ('ent_aurore', 'org_aaaaaa', 'Aurore', '2026-11-17T09:00:00+01:00'),
  ('ent_lumen1', 'org_aaaaaa', 'Lumen', '2026-11-17T09:00:00+01:00'),
  ('ent_other1', 'org_bbbbbb', 'Other', '2026-11-17T09:00:00+01:00');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_camille', 'org_aaaaaa', 'Camille', 'camille@example.test', 'active', 'member', false, '2026-11-17T09:00:00+01:00'),
  ('per_marc01', 'org_aaaaaa', 'Marc', 'marc@example.test', 'active', 'finance_lead', true, '2026-11-17T09:00:00+01:00'),
  ('per_other1', 'org_bbbbbb', 'Ines', 'ines@example.test', 'active', 'finance_lead', true, '2026-11-17T09:00:00+01:00');
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES
  ('mv_garage1', 'ent_aurore', 'BE71 0961 2345 6760', '2026-10-17', 'out', 173140, 'Garage Nordique', 'b1'),
  ('mv_print01', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-03', 'out', 24000, 'Lumiere Print', 'b2'),
  ('mv_lumen01', 'ent_lumen1', 'BE62 5100 0754 7060', '2026-11-03', 'out', 24000, 'Lumiere Print', 'b3');
INSERT INTO document (id, entity_id, file_key, file_name, content_type, source, created_at) VALUES
  ('doc_garage1', 'ent_aurore', 'k1', 'g.jpg', 'image/jpeg', 'photo', '2026-11-17T09:00:00+01:00');
INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ('oi_garage1', 'ent_aurore', 'mv_garage1', 'late', '2026-10-17');
INSERT INTO supplier (id, organisation_id, name) VALUES ('sup_delvaux', 'org_aaaaaa', 'Delvaux');
INSERT INTO bill (id, entity_id, supplier_id, number, total_cents, due_on, iban, file_key, source, stage, created_by, created_at) VALUES
  ('bill_delvaux1', 'ent_aurore', 'sup_delvaux', 'F-1', 61200, '2026-12-01', 'BE62 5100 0754 7060', 'k2', 'photo', 'to_pay', 'per_camille', '2026-11-17T09:00:00+01:00');
INSERT INTO request (id, open_item_id, supplier_email, from_mailbox, subject, body, attachment_file_key, sent_by, sent_at) VALUES
  ('req_garage1', 'oi_garage1', 'invoices@garage.example.test', 'aurore@example.test', 'Invoice', 'Please send', 'k3', 'per_camille', '2026-11-17T09:00:00+01:00');
INSERT INTO approval (id, bill_id, person_id, step, verdict, at) VALUES ('apr_delvaux1', 'bill_delvaux1', 'per_marc01', 1, 'approved', '2026-11-17T09:00:00+01:00');
INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at) VALUES
  ('po_delvaux1', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', '+++090/1122/33417+++', 61200, 'handed_to_bank_app', 'per_marc01', '2026-11-17T09:00:00+01:00');
INSERT INTO event_log (id, organisation_id, person_id, action, record_id, at) VALUES
  ('evt_000001', 'org_aaaaaa', 'per_marc01', 'createPaymentOrder', 'po_delvaux1', '2026-11-17T09:00:00+01:00');
INSERT INTO connection (id, entity_id, kind, provider, state, label) VALUES ('con_bank01', 'ent_aurore', 'bank', 'kbc', 'connected', 'KBC');
INSERT INTO tap_token (token_sha256, person_id, movement_id, expires_at, created_at) VALUES
  (repeat('a', 64), 'per_camille', 'mv_garage1', '2026-11-18T09:00:00+01:00', '2026-11-17T09:00:00+01:00');
INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at) VALUES
  ('per_camille', 'dev-1', repeat('b', 64), 'ios', 'production', '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00');

INSERT INTO result VALUES
  ('version 1 writers fill the defaults: event_log actor person, own_item false',
   (SELECT actor_type = 'person' AND NOT own_item FROM event_log WHERE id = 'evt_000001')),
  ('version 1 writers fill the defaults: payment_order subject bill, release not_needed, not instant',
   (SELECT subject_type = 'bill' AND release_state = 'not_needed' AND NOT instant AND NOT tell_supplier FROM payment_order WHERE id = 'po_delvaux1')),
  ('version 1 writers fill the defaults: organisation channels_off empty, cash kind current, reporting EUR',
   (SELECT channels_off = '{}' AND cash_balance_kind = 'current' AND reporting_currency = 'EUR' FROM organisation WHERE id = 'org_aaaaaa')),
  ('version 1 writers fill the defaults: request state sent, channel email',
   (SELECT state = 'sent' AND channel = 'email' AND kind = 'supplier_document' FROM request WHERE id = 'req_garage1')),
  ('version 1 writers fill the defaults: device app_version 1.0.0; supplier active BE company',
   (SELECT app_version = '1.0.0' FROM device_registration WHERE device_id = 'dev-1')
   AND (SELECT status = 'active' AND country = 'BE' AND kind = 'company' AND group_payments FROM supplier WHERE id = 'sup_delvaux')),

  -- payment_order: one design for bills, pay-backs and cash (wave 2b ruling)
  ('a second order for the WHOLE bill is refused (payment_order_bill_id_key)',
   pg_temp.expect_error($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at)
      VALUES ('po_delvaux2', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 100, 'handed_to_bank_app', 'per_marc01', now())$$, '23505')),
  ('two part orders (part_index 1 and 2) on one bill are accepted',
   pg_temp.expect_ok($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at, part_index)
      VALUES ('po_part0001', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 100, 'draft', NULL, now(), 1),
             ('po_part0002', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 100, 'prepared', NULL, now(), 2)$$)),
  ('a part_index of 21 is refused',
   pg_temp.expect_error($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_at, part_index)
      VALUES ('po_part0021', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'draft', now(), 21)$$, '23514')),
  ('after the bank refuses the whole-bill order, its retry for the whole bill goes in (BILL-67)',
   pg_temp.expect_ok($$UPDATE payment_order SET state = 'refused_by_bank' WHERE id = 'po_delvaux1'$$)
   AND pg_temp.expect_ok($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at, replaces_id)
      VALUES ('po_retry001', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 61200, 'prepared', 'per_marc01', now(), 'po_delvaux1')$$)
   AND pg_temp.expect_error($$INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, created_by, created_at)
      VALUES ('po_retry002', 'bill_delvaux1', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 61200, 'draft', 'per_marc01', now())$$, '23505')),
  ('a pay-back batch order has no bill and names its entity',
   pg_temp.expect_ok($$INSERT INTO payment_order (id, entity_id, bill_id, subject_type, subject_id, batch_id, payee_person_id, from_iban, to_iban, reference, amount_cents, state, created_at)
      VALUES ('po_payback1', 'ent_aurore', NULL, 'pay_back_batch', 'pbt_000001', 'pbt_000001', 'per_camille', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 4200, 'draft', now())$$)),
  ('an order with no bill and no entity is refused (entity_id stays required)',
   pg_temp.expect_error($$INSERT INTO payment_order (id, bill_id, subject_type, subject_id, from_iban, to_iban, reference, amount_cents, state, created_at)
      VALUES ('po_noentity', NULL, 'refund', 'x', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'draft', now())$$, '23502')),
  ('one payee twice in one batch is refused',
   pg_temp.expect_error($$INSERT INTO payment_order (id, entity_id, subject_type, subject_id, batch_id, payee_person_id, from_iban, to_iban, reference, amount_cents, state, created_at)
      VALUES ('po_payback2', 'ent_aurore', 'pay_back_batch', 'pbt_000001', 'pbt_000001', 'per_camille', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'draft', now())$$, '23505')),
  ('a second live order for one cash transfer is refused',
   pg_temp.expect_ok($$INSERT INTO payment_order (id, entity_id, subject_type, subject_id, from_iban, to_iban, reference, amount_cents, state, created_at)
      VALUES ('po_cash0001', 'ent_aurore', 'cash_transfer', 'ctr_000001', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'prepared', now())$$)
   AND pg_temp.expect_error($$INSERT INTO payment_order (id, entity_id, subject_type, subject_id, from_iban, to_iban, reference, amount_cents, state, created_at)
      VALUES ('po_cash0002', 'ent_aurore', 'cash_transfer', 'ctr_000001', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'draft', now())$$, '23505')),
  ('a failed order can be replaced by a new one that points at it',
   pg_temp.expect_ok($$UPDATE payment_order SET state = 'failed', failure_code = 'AM04' WHERE id = 'po_cash0001'$$)
   AND pg_temp.expect_ok($$INSERT INTO payment_order (id, entity_id, subject_type, subject_id, from_iban, to_iban, reference, amount_cents, state, created_at, replaces_id)
      VALUES ('po_cash0003', 'ent_aurore', 'cash_transfer', 'ctr_000001', 'BE71 0961 2345 6760', 'BE62 5100 0754 7060', 'r', 1, 'draft', now(), 'po_cash0001')$$)),
  ('replaces_id must name an existing order',
   pg_temp.expect_error($$UPDATE payment_order SET replaces_id = 'po_nope0000' WHERE id = 'po_cash0003'$$, '23503')),
  ('payment_order state outside the list is refused; subject_type outside the list is refused',
   pg_temp.expect_error($$UPDATE payment_order SET state = 'sent' WHERE id = 'po_delvaux1'$$, '23514')
   AND pg_temp.expect_error($$UPDATE payment_order SET subject_type = 'invoice' WHERE id = 'po_delvaux1'$$, '23514')),
  ('payment_order_bill links an order to bills; a negative amount is refused',
   pg_temp.expect_ok($$INSERT INTO payment_order_bill VALUES ('po_delvaux1', 'bill_delvaux1', 61200, 'EUR')$$)
   AND pg_temp.expect_error($$INSERT INTO payment_order_bill VALUES ('po_part0001', 'bill_delvaux1', -1, 'EUR')$$, '23514')),

  -- bill, document, supplier
  ('bill stage archived, currency USD and source slack are accepted',
   pg_temp.expect_ok($$UPDATE bill SET stage = 'archived', total_currency = 'USD', source = 'slack', held = true, hold_reason = 'x', origin = 'mailbox' WHERE id = 'bill_delvaux1'$$)),
  ('bill currency XXX and source fax are refused',
   pg_temp.expect_error($$UPDATE bill SET total_currency = 'XXX' WHERE id = 'bill_delvaux1'$$, '23514')
   AND pg_temp.expect_error($$UPDATE bill SET source = 'fax' WHERE id = 'bill_delvaux1'$$, '23514')),
  ('bill withheld: amount and currency are null together',
   pg_temp.expect_error($$UPDATE bill SET withheld_cents = 100 WHERE id = 'bill_delvaux1'$$, '23514')),
  ('document source camera_roll with role invoice, sha256 and pages is accepted; a bad sha256 is refused',
   pg_temp.expect_ok($$UPDATE document SET source = 'camera_roll', role = 'invoice', sha256 = repeat('c', 64), pages = 2, bill_id = 'bill_delvaux1' WHERE id = 'doc_garage1'$$)
   AND pg_temp.expect_error($$UPDATE document SET sha256 = 'XYZ' WHERE id = 'doc_garage1'$$, '23514')),
  ('supplier status and payment terms out of range are refused',
   pg_temp.expect_error($$UPDATE supplier SET status = 'blocked' WHERE id = 'sup_delvaux'$$, '23514')
   AND pg_temp.expect_error($$UPDATE supplier SET payment_terms_days = 366 WHERE id = 'sup_delvaux'$$, '23514')),

  -- round 2
  ('a draft bill with no number, total, due date or bank account goes in; source portal is accepted',
   pg_temp.expect_ok($$INSERT INTO bill (id, entity_id, supplier_id, file_key, source, stage, created_at) VALUES ('bill_draft001', 'ent_aurore', 'sup_delvaux', 'k9', 'portal', 'to_check', now())$$)),
  ('an approval written by a version 1 writer is round 1', (SELECT round = 1 FROM approval WHERE id = 'apr_delvaux1')),
  ('a payments connection (stripe) at organisation level is accepted',
   pg_temp.expect_ok($$INSERT INTO connection (id, organisation_id, kind, provider, state, label) VALUES ('con_stripe1', 'org_aaaaaa', 'payments', 'stripe', 'connected', 'Stripe')$$)),
  ('a document of an outside approval step names its task; a wrong task id is refused',
   pg_temp.expect_error($$UPDATE document SET approval_task_id = 'bill_x00000' WHERE id = 'doc_garage1'$$, '23514')),
  -- connection, person
  ('an organisation-level slack connection has no entity',
   pg_temp.expect_ok($$INSERT INTO connection (id, entity_id, organisation_id, kind, provider, state, label, workspace_id)
      VALUES ('con_slack01', NULL, 'org_aaaaaa', 'slack', 'slack', 'connected', 'Slack', 'T0001')$$)),
  ('a connection with neither entity nor organisation is refused',
   pg_temp.expect_error($$INSERT INTO connection (id, entity_id, kind, provider, state, label) VALUES ('con_none01', NULL, 'teams', 'microsoft_teams', 'connected', 'Teams')$$, '23514')),
  ('an accounting connection (odoo, linked) is accepted; kind fax is refused',
   pg_temp.expect_ok($$INSERT INTO connection (id, organisation_id, kind, provider, state, label) VALUES ('con_odoo01', 'org_aaaaaa', 'accounting', 'odoo', 'linked', 'Odoo')$$)
   AND pg_temp.expect_error($$INSERT INTO connection (id, organisation_id, kind, provider, state, label) VALUES ('con_fax001', 'org_aaaaaa', 'fax', 'odoo', 'linked', 'Fax')$$, '23514')),
  ('one slack user id belongs to one person of an organisation; another organisation may reuse it',
   pg_temp.expect_ok($$UPDATE person SET slack_user_id = 'U001' WHERE id = 'per_camille'$$)
   AND pg_temp.expect_error($$UPDATE person SET slack_user_id = 'U001' WHERE id = 'per_marc01'$$, '23505')
   AND pg_temp.expect_ok($$UPDATE person SET slack_user_id = 'U001' WHERE id = 'per_other1'$$)),
  ('person status on_hold is accepted; managed_by robot is refused',
   pg_temp.expect_ok($$UPDATE person SET status = 'on_hold' WHERE id = 'per_camille'$$)
   AND pg_temp.expect_error($$UPDATE person SET managed_by = 'robot' WHERE id = 'per_camille'$$, '23514')),
  ('organisation channels_off accepts slack and refuses fax',
   pg_temp.expect_ok($$UPDATE organisation SET channels_off = '{slack,push}' WHERE id = 'org_aaaaaa'$$)
   AND pg_temp.expect_error($$UPDATE organisation SET channels_off = '{fax}' WHERE id = 'org_aaaaaa'$$, '23514')),

  -- approval, request, tap_token, open_item, event_log, duplicate, movement, device
  ('an approval by timeout has no person and no reason; changes_requested without a reason is refused',
   pg_temp.expect_ok($$INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at, subject_type, subject_id, source)
      VALUES ('apr_timeout', 'ent_aurore', 'bill_delvaux1', NULL, 2, 'approved_by_timeout', now(), 'bill', 'bill_delvaux1', 'timeout')$$)
   AND pg_temp.expect_error($$INSERT INTO approval (id, bill_id, person_id, step, verdict, at) VALUES ('apr_changes', 'bill_delvaux1', 'per_marc01', 1, 'changes_requested', now())$$, '23514')),
  ('an outside message draft needs no open item, no sender and no send time',
   pg_temp.expect_ok($$INSERT INTO request (id, entity_id, kind, subject_type, subject_id, channel, to_address, state)
      VALUES ('req_draft01', 'ent_aurore', 'supplier_document', 'bill', 'bill_delvaux1', 'email', 'x@example.test', 'draft')$$)),
  ('a tap token with a subject and no movement is accepted',
   pg_temp.expect_ok($$INSERT INTO tap_token (token_sha256, person_id, movement_id, subject_type, subject_id, expires_at, created_at)
      VALUES (repeat('d', 64), 'per_camille', NULL, 'bill', 'bill_delvaux1', now() + interval '1 day', now())$$)),
  ('open item reason cancelled is accepted',
   pg_temp.expect_ok($$UPDATE open_item SET reason_code = 'cancelled', reason_set_at = now() WHERE id = 'oi_garage1'$$)),
  ('event_log entity_id must name an entity; actor_type robot is refused',
   pg_temp.expect_error($$INSERT INTO event_log (id, organisation_id, action, record_id, at, entity_id) VALUES ('evt_000002', 'org_aaaaaa', 'a', 'r', now(), 'ent_nope00')$$, '23503')
   AND pg_temp.expect_error($$INSERT INTO event_log (id, organisation_id, action, record_id, at, actor_type) VALUES ('evt_000003', 'org_aaaaaa', 'a', 'r', now(), 'robot')$$, '23514')),
  ('a duplicate pair may span two entities, with second_entity_id the second movement''s entity',
   pg_temp.expect_ok($$INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields, second_entity_id)
      VALUES ('dup_cross01', 'ent_aurore', 'mv_print01', 'mv_lumen01', ARRAY['supplier', 'amount'], 'ent_lumen1')$$)
   AND pg_temp.expect_error($$INSERT INTO duplicate (id, entity_id, first_movement_id, second_movement_id, shared_fields, second_entity_id)
      VALUES ('dup_cross02', 'ent_aurore', 'mv_print01', 'mv_lumen01', ARRAY['supplier', 'amount'], 'ent_aurore')$$, '23503')),
  ('movement in USD with an original amount is accepted; original amount without its currency is refused',
   pg_temp.expect_ok($$UPDATE movement SET amount_currency = 'USD', original_amount_cents = 100, original_amount_currency = 'EUR' WHERE id = 'mv_print01'$$)
   AND pg_temp.expect_error($$UPDATE movement SET original_amount_currency = NULL WHERE id = 'mv_print01'$$, '23514')),
  ('device platform macos is accepted; android is refused',
   pg_temp.expect_ok($$UPDATE device_registration SET platform = 'macos' WHERE device_id = 'dev-1'$$)
   AND pg_temp.expect_error($$UPDATE device_registration SET platform = 'android' WHERE device_id = 'dev-1'$$, '23514'));

-- the backfills below run on rows a version 1 writer left without a subject
UPDATE payment_order SET subject_id = NULL WHERE id = 'po_delvaux1';
UPDATE approval SET subject_id = NULL WHERE id = 'apr_delvaux1';
UPDATE tap_token SET subject_id = NULL WHERE movement_id = 'mv_garage1';
UPDATE request SET subject_id = NULL WHERE id = 'req_garage1';
UPDATE connection SET organisation_id = NULL WHERE id = 'con_bank01';
