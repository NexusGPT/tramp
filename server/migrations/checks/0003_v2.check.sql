-- Behaviour check of 0003_v2_records on a throwaway database: every row printed must read `ok|t`.
-- Runs inside one transaction and rolls back, so it leaves no row behind.
-- Run by server/src/db/schema-v2/verify-v2.ts, or alone:
--   psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -f server/migrations/checks/0003_v2.check.sql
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

-- expect_ok(sql): true when the statement runs (its effect is undone by the final ROLLBACK)
CREATE FUNCTION pg_temp.expect_ok(stmt text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RETURN true;
EXCEPTION WHEN others THEN
  RAISE NOTICE 'expect_ok failed: % (%)', SQLERRM, SQLSTATE;
  RETURN false;
END $$;

CREATE TEMP TABLE v2_table (name text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO v2_table VALUES
  ('accounting_field'), ('field_option'), ('coding'), ('coding_value'), ('coding_feedback'), ('movement_line'),
  ('sync_item'), ('sync_run'), ('sync_setting'), ('ai_proposal'), ('ai_import_run'), ('ai_usage'),
  ('ai_reconciliation'), ('approval_flow'), ('approval_policy'), ('approval_task'), ('bill_alert'), ('bill_line'),
  ('budget_line'), ('budget_link'), ('threshold_notice'), ('cash_forecast'), ('cash_transfer'), ('balance_snapshot'),
  ('ask_thread'), ('ask_turn'), ('dashboard'), ('report'), ('dev_app'), ('dev_token'), ('attendee'), ('expense'),
  ('memo_rule'), ('policy_check'), ('policy_rule'), ('requirement'), ('intake_mail'), ('accrual'),
  ('bank_statement'), ('close_period'), ('close_task'), ('fx_rate'), ('notice'), ('notice_delivery'),
  ('notice_preference'), ('item_receipt'), ('item_receipt_line'), ('po_match'), ('purchase_order'),
  ('purchase_order_line'), ('customer'), ('customer_payment'), ('invoice'), ('payment_application'), ('pay_back'),
  ('pay_back_line'), ('payee_account'), ('payment_batch'), ('repayment'), ('pay_back_setting'), ('department'),
  ('location'), ('role'), ('security_setting'), ('workbook'), ('workbook_link'), ('workbook_turn'),
  ('workbook_version'), ('trip'), ('trip_link'), ('trip_segment'), ('supplier_bank_account'), ('supplier_change'),
  ('accounting_policy'), ('accounting_settings'), ('coding_rule'), ('field_filter'), ('policy_file'),
  ('policy_suggestion'), ('split_template'), ('tax_check'), ('tax_country_setting'), ('vat_claim'), ('export_file'),
  ('export_layout'), ('field_map'), ('sftp_job'), ('supplier_link'), ('agent_identity'), ('ai_call'), ('ai_helper'),
  ('ai_instruction'), ('ai_setting'), ('ai_tool_link'), ('helper_run'), ('knowledge_space'), ('ai_briefing'),
  ('ai_key'), ('ai_label'), ('ai_limit'), ('ai_limit_alert'), ('ai_price'), ('ai_saving'), ('ai_spike'),
  ('approval_block'), ('approval_limit'), ('approval_matrix'), ('approval_policy_version'), ('approval_reminder'),
  ('approver_owner'), ('calendar_absence'), ('delegation'), ('bill_link'), ('bill_series'), ('column_map'),
  ('credit_use'), ('fee_form'), ('fee_form_line'), ('intake_rule'), ('outside_fee_payment'), ('pay_application'),
  ('portal_person'), ('profile_share'), ('reading_note'), ('supplier_credit'), ('supplier_login'), ('upload'),
  ('budget'), ('budget_owner'), ('budget_rollup'), ('limit_increase'), ('limit_link'), ('program_group'),
  ('spend_limit'), ('spend_limit_member'), ('spend_program'), ('cash_account'), ('cash_alert'), ('cash_category'),
  ('cash_input'), ('export_run'), ('export_target'), ('insight'), ('saved_view'), ('scheduled_export'), ('share'),
  ('software_app'), ('warehouse_credential'), ('app_listing'), ('app_suggestion'), ('auth_code'), ('custom_column'),
  ('custom_row'), ('custom_table'), ('dev_task'), ('trusted_issuer'), ('verified_domain'), ('webhook'),
  ('webhook_delivery'), ('webhook_event'), ('bank_card'), ('comment'), ('declaration'), ('handbook'),
  ('handbook_ack'), ('mailbox_opt_out'), ('policy_passage'), ('policy_version'), ('reminder_pause'),
  ('client_install'), ('intake_address'), ('receipt_fetch'), ('site_use'), ('capture'), ('accrual_line'),
  ('close_task_template'), ('reconciliation'), ('reconciliation_line'), ('schedule'), ('schedule_entry'),
  ('bank_account_move'), ('country_rule'), ('entity_import'), ('supplier_identity'), ('vat_check'),
  ('chat_channel_rule'), ('pending_confirmation'), ('sender_address'), ('catalog'), ('catalog_item'),
  ('po_settings'), ('purchase_order_version'), ('purchase_request'), ('purchase_request_line'), ('question'),
  ('sourcing_event'), ('sourcing_reply'), ('billing_schedule'), ('case_reply'), ('collection_case'), ('credit_note'),
  ('customer_contact'), ('customer_import'), ('invoice_line'), ('invoice_series'), ('product'), ('product_price'),
  ('refund'), ('revenue_entry'), ('schedule_phase'), ('write_off'), ('allowance_day'), ('allowance_rate'),
  ('pay_back_group'), ('pay_back_schedule'), ('acts_for'), ('authenticator'), ('email_domain'),
  ('identity_provider'), ('invite_link'), ('organisation_closure'), ('people_group'), ('person_field'),
  ('protect_token'), ('sign_in'), ('sign_in_approval'), ('sync_issue'), ('trusted_device'), ('sheet_style'),
  ('workbook_file'), ('traveller_profile'), ('app_usage'), ('contract'), ('contract_line'), ('contract_link'),
  ('contract_term'), ('contract_upload'), ('renewal_brief'), ('supplier_category'), ('supplier_contact'),
  ('supplier_duplicate'), ('supplier_field'), ('supplier_field_value'), ('supplier_file'), ('supplier_form'),
  ('supplier_group');

-- ---------- the shape ----------
INSERT INTO result
SELECT 'the 246 tables of 0003 exist (' || count(*) || ' of 246)', count(*) = 246
FROM v2_table v JOIN information_schema.tables t ON t.table_schema = current_schema() AND t.table_name = v.name;

INSERT INTO result
SELECT 'balance_snapshot and pay_back_setting exist', count(*) = 2
FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN ('balance_snapshot', 'pay_back_setting');

INSERT INTO result
SELECT 'every 0003 table with an id has its primary key on id (' || count(*) || ' of 243)', count(*) = 243
FROM v2_table v
JOIN pg_constraint co ON co.conrelid = v.name::regclass AND co.contype = 'p'
JOIN pg_attribute a ON a.attrelid = co.conrelid AND a.attnum = co.conkey[1] AND a.attname = 'id'
WHERE cardinality(co.conkey) = 1;

INSERT INTO result
SELECT 'every 0003 table with an id checks its id prefix (' || count(*) || ' of 243)', count(*) = 243
FROM v2_table v
WHERE v.name NOT IN ('auth_code', 'acts_for', 'protect_token') AND EXISTS (SELECT 1 FROM pg_constraint co WHERE co.conrelid = v.name::regclass AND co.contype = 'c'
              AND pg_get_constraintdef(co.oid) LIKE '%(id ~ ''^%');

INSERT INTO result
SELECT 'the 3 natural-key stores have their key as primary key and no id column (' || count(*) || ' of 3)', count(*) = 3
FROM v2_table v
JOIN pg_constraint co ON co.conrelid = v.name::regclass AND co.contype = 'p'
WHERE v.name IN ('auth_code', 'acts_for', 'protect_token')
  AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = co.conrelid AND a.attname = 'id' AND NOT a.attisdropped);

INSERT INTO result
SELECT 'every foreign key column of 0003 leads an index (' || count(*) || ' without one)', count(*) = 0
FROM pg_constraint co JOIN v2_table v ON co.conrelid = v.name::regclass
WHERE co.contype = 'f'
  AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = co.conrelid AND i.indkey[0] = co.conkey[1]);

INSERT INTO result
-- the only defaults are the "default empty" lists the area files state (server/src/db/schema-v2/map.ts COLUMN_DEFAULTS)
SELECT 'no 0003 column has a default but the four of map.ts COLUMN_DEFAULTS (the writer gives every other column)', count(*) = 0
FROM information_schema.columns c JOIN v2_table v ON c.table_name = v.name
WHERE c.table_schema = current_schema() AND c.column_default IS NOT NULL
  AND (c.table_name || '.' || c.column_name) NOT IN ('ai_key.labels', 'ai_limit.extra_recipients', 'ai_limit.excluded_key_ids', 'ai_limit.thresholds');

INSERT INTO result
SELECT 'no money column of 0003 is a float or numeric', count(*) = 0
FROM information_schema.columns c JOIN v2_table v ON c.table_name = v.name
WHERE c.table_schema = current_schema() AND (c.column_name LIKE '%\_cents' OR c.column_name LIKE '%\_micros')
  AND c.data_type <> 'bigint';

-- ---------- invented rows the later checks lean on (version 1 tables) ----------
INSERT INTO organisation VALUES ('org_aaaaaa', 'Group A', true, 'Centre', 'Centres', '2026-11-17T09:00:00+01:00');
INSERT INTO organisation VALUES ('org_bbbbbb', 'Group B', false, 'Company', 'Companies', '2026-11-17T09:00:00+01:00');
INSERT INTO entity (id, organisation_id, name, created_at) VALUES
  ('ent_aurore', 'org_aaaaaa', 'Aurore', '2026-11-17T09:00:00+01:00'),
  ('ent_lumen1', 'org_aaaaaa', 'Lumen', '2026-11-17T09:00:00+01:00');
INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at) VALUES
  ('per_marc01', 'org_aaaaaa', 'Marc', 'marc@example.test', 'active', 'finance_lead', true, '2026-11-17T09:00:00+01:00');
INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id) VALUES
  ('mv_lumen01', 'ent_lumen1', 'BE62 5100 0754 7060', '2026-11-05', 'out', 120000, 'Shop', 'b1');
INSERT INTO connection (id, entity_id, kind, provider, state, label) VALUES
  ('con_ai0001', 'ent_aurore', 'mailbox', 'gmail', 'connected', 'AI provider mail');

-- ---------- valid rows go in ----------
INSERT INTO result SELECT 'a valid movement line goes in (Money as cents + currency)', pg_temp.expect_ok($q$
  INSERT INTO movement_line VALUES ('mvl_line01', 'org_aaaaaa', 'mv_lumen01', 80000, 'EUR', 'Lumen part', 0)$q$);
INSERT INTO result SELECT 'a balance snapshot with no amounts yet goes in (nullable Money all null)', pg_temp.expect_ok($q$
  INSERT INTO balance_snapshot (id, organisation_id, entity_id, bank_account_iban, on_date, current_cents, current_currency, available_cents, available_currency, read_at) VALUES ('bal_aurore1', 'org_aaaaaa', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-17',
    NULL, NULL, NULL, NULL, '2026-11-17T08:00:00+01:00')$q$);
INSERT INTO result SELECT 'a pay-back setting of Aurore goes in (Rate as micros + currency + per)', pg_temp.expect_ok($q$
  INSERT INTO pay_back_setting VALUES ('pbst_aurore1', 'org_aaaaaa', 'ent_aurore', true, true, true, false,
    420000, 'EUR', 'km', 50000, 'EUR', 200, 'manager_then_finance_lead', 25, 'Pay-back {month}', '2026-11-17T09:00:00+01:00')$q$);
INSERT INTO result SELECT 'the security setting of Group A goes in', pg_temp.expect_ok($q$
  INSERT INTO security_setting VALUES ('secs_groupa1', 'org_aaaaaa', '{"rol_member01": ["email_code"]}'::jsonb, NULL, false, 7, 30)$q$);
INSERT INTO result SELECT 'an ECB rate goes in (fx_rate has no organisation)', pg_temp.expect_ok($q$
  INSERT INTO fx_rate VALUES ('fxr_usd20261117', 'USD', '2026-11-17', 1054300, 'USD', 'euro', 'ecb', '2026-11-17T16:00:00+01:00')$q$);
INSERT INTO result SELECT 'a dashboard with a jsonb layout goes in', pg_temp.expect_ok($q$
  INSERT INTO dashboard VALUES ('dsh_home0001', 'org_aaaaaa', 'Home', 'built_in', 'home', 'per_marc01', '[]'::jsonb,
    '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', 1)$q$);
INSERT INTO result SELECT 'a provider charge reconciled at zero difference goes in (SignedMoney zero is positive)', pg_temp.expect_ok($q$
  INSERT INTO ai_reconciliation VALUES ('airc_nov0001', 'org_aaaaaa', 'con_ai0001', '2026-11', NULL, 4200, 'EUR',
    'mv_lumen01', NULL, 0, 'EUR', 'positive', NULL, 'matched', NULL)$q$);
INSERT INTO result SELECT 'a workbook and its first version go in together (the current-version key is checked at commit)', pg_temp.expect_ok($q$
  INSERT INTO workbook (id, organisation_id, entity_id, name, owner_id, keep, session_id, current_version_id, template, lock_person_id, lock_until, created_at, updated_at, deleted_at)
    VALUES ('wb_aurore13w1', 'org_aaaaaa', NULL, 'Aurore 13-week cash', 'per_marc01', 'kept', NULL, 'wbv_aur13w001', 'blank', NULL, NULL, '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', NULL);
  INSERT INTO workbook_version (id, organisation_id, workbook_id, number, content_key, source, turn_id, author_id, summary, cell_count, created_at)
    VALUES ('wbv_aur13w001', 'org_aaaaaa', 'wb_aurore13w1', 1, '{}'::jsonb, 'person', NULL, 'per_marc01', 'First version', 0, '2026-11-17T09:00:00+01:00');
  SET CONSTRAINTS workbook_current_version_id_fkey IMMEDIATE$q$);
INSERT INTO result SELECT 'a workbook whose current version never comes is refused at commit', pg_temp.expect_error($q$
  INSERT INTO workbook (id, organisation_id, entity_id, name, owner_id, keep, session_id, current_version_id, template, lock_person_id, lock_until, created_at, updated_at, deleted_at)
    VALUES ('wb_aurore13w2', 'org_aaaaaa', NULL, 'No version', 'per_marc01', 'kept', NULL, 'wbv_nothere01', 'blank', NULL, NULL, '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', NULL);
  SET CONSTRAINTS workbook_current_version_id_fkey IMMEDIATE$q$, '23503');
INSERT INTO result SELECT 'the reserved-word columns read when quoted ("group", "on", "check")', pg_temp.expect_ok($q$
  SELECT n."group", p."group", p."on", b."check", a."check" FROM notice n, notice_preference p, bank_statement b, payee_account a LIMIT 0$q$);

-- ---------- wrong rows are refused ----------
INSERT INTO result SELECT 'a negative amount is refused', pg_temp.expect_error($q$
  INSERT INTO movement_line VALUES ('mvl_line02', 'org_aaaaaa', 'mv_lumen01', -1, 'EUR', NULL, 1)$q$, '23514');
INSERT INTO result SELECT 'a currency outside tramp''s list is refused', pg_temp.expect_error($q$
  INSERT INTO movement_line VALUES ('mvl_line03', 'org_aaaaaa', 'mv_lumen01', 100, 'XXX', NULL, 1)$q$, '23514');
INSERT INTO result SELECT 'a line of a movement that does not exist is refused', pg_temp.expect_error($q$
  INSERT INTO movement_line VALUES ('mvl_line04', 'org_aaaaaa', 'mv_nothere1', 100, 'EUR', NULL, 1)$q$, '23503');
INSERT INTO result SELECT 'a line of another organisation that does not exist is refused', pg_temp.expect_error($q$
  INSERT INTO movement_line VALUES ('mvl_line05', 'org_nothere', 'mv_lumen01', 100, 'EUR', NULL, 1)$q$, '23503');
INSERT INTO result SELECT 'an id with another table''s prefix is refused', pg_temp.expect_error($q$
  INSERT INTO movement_line VALUES ('mv_line0006', 'org_aaaaaa', 'mv_lumen01', 100, 'EUR', NULL, 1)$q$, '23514');
INSERT INTO result SELECT 'half a Money (cents without currency) is refused', pg_temp.expect_error($q$
  INSERT INTO balance_snapshot (id, organisation_id, entity_id, bank_account_iban, on_date, current_cents, current_currency, available_cents, available_currency, read_at) VALUES ('bal_aurore2', 'org_aaaaaa', 'ent_aurore', 'BE71 0961 2345 6760', '2026-11-18',
    1000, NULL, NULL, NULL, '2026-11-18T08:00:00+01:00')$q$, '23514');
INSERT INTO result SELECT 'an IBAN that is not IBAN-shaped is refused', pg_temp.expect_error($q$
  INSERT INTO balance_snapshot (id, organisation_id, entity_id, bank_account_iban, on_date, current_cents, current_currency, available_cents, available_currency, read_at) VALUES ('bal_aurore3', 'org_aaaaaa', 'ent_aurore', 'not an iban', '2026-11-18',
    NULL, NULL, NULL, NULL, '2026-11-18T08:00:00+01:00')$q$, '23514');
INSERT INTO result SELECT 'a second pay-back setting for one entity is refused (DM-Q7)', pg_temp.expect_error($q$
  INSERT INTO pay_back_setting VALUES ('pbst_aurore2', 'org_aaaaaa', 'ent_aurore', true, true, true, false,
    NULL, NULL, NULL, NULL, NULL, 200, 'manager', NULL, NULL, '2026-11-17T09:00:00+01:00')$q$, '23505');
INSERT INTO result SELECT 'a pay-back setting of another entity goes in', pg_temp.expect_ok($q$
  INSERT INTO pay_back_setting VALUES ('pbst_lumen01', 'org_aaaaaa', 'ent_lumen1', true, true, false, false,
    NULL, NULL, NULL, NULL, NULL, 200, 'finance_lead', NULL, NULL, '2026-11-17T09:00:00+01:00')$q$);
INSERT INTO result SELECT 'a Rate with a part missing is refused', pg_temp.expect_error($q$
  INSERT INTO pay_back_setting VALUES ('pbst_other01', 'org_bbbbbb', 'ent_lumen1', true, true, false, false,
    420000, 'EUR', NULL, NULL, NULL, 200, 'finance_lead', NULL, NULL, '2026-11-17T09:00:00+01:00')$q$, '23514');
INSERT INTO result SELECT 'a second security setting for one organisation is refused (DM-Q6)', pg_temp.expect_error($q$
  INSERT INTO security_setting VALUES ('secs_groupa2', 'org_aaaaaa', '{}'::jsonb, NULL, true, NULL, NULL)$q$, '23505');
INSERT INTO result SELECT 'a rate per week is refused (per is km, day, night, unit or euro)', pg_temp.expect_error($q$
  INSERT INTO fx_rate VALUES ('fxr_usd20261118', 'USD', '2026-11-18', 1054300, 'USD', 'week', 'ecb', '2026-11-18T16:00:00+01:00')$q$, '23514');
INSERT INTO result SELECT 'a negative zero difference is refused (zero is positive)', pg_temp.expect_error($q$
  INSERT INTO ai_reconciliation VALUES ('airc_nov0002', 'org_aaaaaa', 'con_ai0001', '2026-11', NULL, 4200, 'EUR',
    NULL, NULL, 0, 'EUR', 'negative', NULL, 'matched', NULL)$q$, '23514');
INSERT INTO result SELECT 'a month that is not YYYY-MM is refused', pg_temp.expect_error($q$
  INSERT INTO ai_reconciliation VALUES ('airc_nov0003', 'org_aaaaaa', 'con_ai0001', '2026-13', NULL, 4200, 'EUR',
    NULL, NULL, NULL, NULL, NULL, NULL, 'open', NULL)$q$, '23514');
INSERT INTO result SELECT 'a dashboard kind outside the enum is refused', pg_temp.expect_error($q$
  INSERT INTO dashboard VALUES ('dsh_home0002', 'org_aaaaaa', 'Other', 'other', NULL, NULL, '[]'::jsonb,
    '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', 1)$q$, '23514');
INSERT INTO result SELECT 'a dashboard name over 80 characters is refused', pg_temp.expect_error(format($q$
  INSERT INTO dashboard VALUES ('dsh_home0003', 'org_aaaaaa', %L, 'custom', NULL, NULL, '[]'::jsonb,
    '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', 1)$q$, repeat('x', 81)), '23514');
INSERT INTO result SELECT 'a dashboard with no layout is refused', pg_temp.expect_error($q$
  INSERT INTO dashboard VALUES ('dsh_home0004', 'org_aaaaaa', 'Empty', 'custom', NULL, NULL, NULL,
    '2026-11-17T09:00:00+01:00', '2026-11-17T09:00:00+01:00', 1)$q$, '23502');
INSERT INTO result SELECT 'a coding confidence of 101 is refused (0 to 100)', pg_temp.expect_error($q$
  INSERT INTO coding (id, organisation_id, entity_id, subject_type, subject_id, state, source, confidence,
    accounting_date, version) VALUES ('cod_lumen001', 'org_aaaaaa', 'ent_lumen1', 'movement', 'mv_lumen01', 'to_review',
    'ai', 101, '2026-11-05', 0)$q$, '23514');
INSERT INTO result SELECT 'a coding subject that is not an id is refused', pg_temp.expect_error($q$
  INSERT INTO coding (id, organisation_id, entity_id, subject_type, subject_id, state, source, confidence,
    accounting_date, version) VALUES ('cod_lumen002', 'org_aaaaaa', 'ent_lumen1', 'movement', 'Lumen movement', 'to_review',
    'ai', 50, '2026-11-05', 0)$q$, '23514');

-- ---------- version 1 is left as it was ----------
INSERT INTO result
SELECT 'a version 1 movement with a line can not be deleted while the line exists', pg_temp.expect_error($q$
  DELETE FROM movement WHERE id = 'mv_lumen01'$q$, '23503');

SELECT name, ok FROM result;
ROLLBACK;
