"""The fixes stores.py applies after reading the area files: what an area part asked for that the words of its section 5
do not give the generator (docs/CORE-SEAMS-V2.md "Added during wave 2b" and "Later additions", the lead's relays of
15-16 Dec 2026). A class of misreads is fixed in stores.py itself; this file holds only what one store needs.

A field is (snake_case name, zod expression, example value, required, description). In FIX:
  fields  -- the store's whole field list (id and organisation_id are added by stores.py), from an area's exact table;
  drop    -- misread fields to remove;
  set     -- fields to replace in place (or append when absent).
ADD holds stores no section-5 line defines in a form the generator reads; each names its source.
"""

S = "z.string().min(1)"
T = "z.string()"

FIX = {
    # ---- security-roles: svc-security-sign-in's tables (its tests' fixture pending-tables.sql, 16 Dec) ----
    "authenticator": {"src": "svc-security-sign-in: secret_ciphertext + secret_last4 in place of `secret`", "fields": [
        ("person_id", 'idOf("per")', "per_demo01", True, ""),
        ("name", "z.string().min(1).max(60)", "iPhone 1Password", True, ""),
        ("secret_ciphertext", S, "ciphertext-demo", True, "encrypted, never returned (SEC-64)"),
        ("secret_last4", "z.string().min(1).max(4)", "AB12", True, "shown in the list"),
        ("created_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, ""),
        ("last_used_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, "")]},
    "trusted_device": {"src": "svc-security-sign-in fixture", "fields": [
        ("person_id", 'idOf("per")', "per_demo01", True, ""),
        ("device_hash", S, "hash-demo", True, "hash of a random cookie or Keychain value"),
        ("name", S, "Chrome on Mac", True, ""),
        ("trusted_until", "IsoDateTime", "2026-12-17T09:12:00+01:00", True, ""),
        ("revoked_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, ""),
        ("created_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")]},
    "sign_in": {"src": "svc-security-sign-in fixture (sign_in.device_hash added)", "fields": [
        ("person_id", 'idOf("per")', "per_demo01", False, "null for an unknown email"),
        ("method", S, "email_code", True, ""),
        ("second_step", 'z.enum(["none", "authenticator", "email_code", "passkey", "iphone", "provider"])', "none", True, ""),
        ("ip", S, "192.0.2.10", True, ""),
        ("place", T, "Brussels, Belgium", False, "city, country"),
        ("network", T, "Example ISP", False, "provider name"),
        ("device", S, "Chrome on Mac", True, ""),
        ("device_hash", S, "hash-demo", False, "the hash of the device token, so a new device is computable"),
        ("new_device", "z.boolean()", False, True, ""),
        ("result", 'z.enum(["ok", "refused", "locked"])', "ok", True, ""),
        ("at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, ""),
        ("alert_sent_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, "")]},
    "protect_token": {"src": "svc-security-sign-in fixture", "fields": [
        ("token_sha256", 'z.string().regex(/^[0-9a-f]{64}$/)', "a" * 64, True, "the store's key"),
        ("person_id", 'idOf("per")', "per_demo01", True, ""),
        ("sign_in_id", 'idOf("sgi")', "sgi_demo01", True, ""),
        ("expires_at", "IsoDateTime", "2026-11-19T09:12:00+01:00", True, "48 hours"),
        ("used_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, "")]},
    "people_group": {"src": "security-roles.md:381: members and roles are the link tables group_person and group_role, never columns",
                     "drop": ["member", "role"], "set": {}},
    "supplier_form": {"src": "svc-suppliers (the lead's relay, 16 Dec): the form's code; asks also takes file:<type> (vendors.md:307)", "set": {
        "asks": ('z.array(z.string().regex(/^(bank_details|tax_details|file:[a-z][a-z0-9_]*)$/))', ["bank_details"], True,
                 "text[]: `bank_details`, `tax_details`, `file:<type>`"),
        "code_sha256": ('z.string().regex(/^[0-9a-f]{64}$/)', "a" * 64, False, "the emailed code, hashed"),
        "code_expires_at": ("IsoDateTime", "2026-11-17T09:27:00+01:00", False, "")}},
    # ---- ai-cost: svc-ai-cost core seams 5, 6, 11 (ai-cost.md 5.7, 5.10) ----
    "ai_limit_alert": {"src": "svc-ai-cost seam 5: one subject of two; the alert row is written before its notice (spec 5.7)", "set": {
        "subject_person_id": ('idOf("per")', "per_demo01", False, "the person the limit counted; or ai_key_id"),
        "ai_key_id": ('idOf("aik")', None, False, "the key the limit counted; or subject_person_id"),
        "notice_id": ('idOf("ntc")', None, False, "set once the notice is sent (the alert row comes first, spec 5.7)")}},
    "ai_saving": {"src": "svc-ai-cost seam 6 (ai-cost.md 5.10)", "set": {"rule": ("z.string().min(1)", "unused_key_30_days", True, "")}},
    # ---- round 2 (docs/CORE-SEAMS-V2.md "## Round 2 (16 Dec 2026)") ----
    "bill_setting": {"src": "lead's ruling of round 2 (bill-pay.md:410, BILL-32, 34, 45, 47, 88)", "fields": [
        ("submission_rules", "JsonValue", [], True, "jsonb: the AND/OR rule set of BILL-32"),
        ("review_policy_text", "z.string()", "", True, "the written review policy (BILL-34)"),
        ("restart_list", "JsonValue", [], True, "jsonb: fields added to the four that always restart approvals (BILL-47)"),
        ("approver_editing", 'z.enum(["off", "on"])', "off", True, "on: approvers may edit the bill except total, bank details, supplier (BILL-45)"),
        ("sync_moment", 'z.enum(["at_creation", "after_approval"])', "after_approval", True, "when a bill is pushed to the accounting software (BILL-88)"),
        ("updated_by", "PersonId", "per_demo01", True, ""),
        ("updated_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")]},
    "helper_run": {"src": "lead's ruling of round 2 (svc-ai-helpers seam 8): a time to order the runs", "set": {
        "created_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")}},
    "schedule_phase": {"src": "lead's ruling of round 2 (svc-invoices seam 9): a billing schedule's prefix is bsc_", "set": {
        "schedule_id": ('idOf("bsc")', "bsc_demo01", True, "receivables.md:308 (yes)")}},
    "limit_increase": {"src": "svc-budgets seam 8: `ended` is a state (budgets.md:381), never a column", "drop": ["ended"], "set": {
        "state": ('z.enum(["waiting", "approved", "rejected", "ended"])', "waiting", True, "")}},
    "spend_limit": {"src": "svc-budgets seam 8: a one-time increase has an end date (budgets.md:351)", "set": {
        "one_time_increase_ends_on": ("IsoDate", "2026-11-30", False, "the end of one_time_increase; null with it")}},
    "limit_link": {"src": "svc-budgets seam 8: a breach is out_of_policy (budgets.md 5.8)", "set": {
        "verdict": ('z.enum(["ok", "needs_review", "out_of_policy"])', "ok", False, "")}},
    "traveller_profile": {"src": "svc-travel seam 5: name_on_id is text", "set": {
        "name_on_id": ("z.string().min(1)", "Camille Martin", True, "the name as on the identity document")}},
    "delegation": {"src": "svc-approvals seam 7: the W7 field 'follow calendar' (approvals.md:253, APR-44)", "set": {
        "follow_calendar": ("z.boolean()", False, True, "start and end the delegation from the calendar's absences")}},
    "invoicing_settings": {"src": "svc-invoices seam 1: the series a finalise numbers from", "set": {
        "series_id": ('idOf("ivs")', "ivs_demo01", False, "the invoice series last chosen")}},
    # ---- round 3 (the lead's list of 16 Dec, svc-security-sign-in) ----
    "identity_provider": {"src": "round 3: a SAML entity id is a URI, never an ent_ id (the misread class)", "set": {
        "idp_entity_id": ("z.string().min(1).max(500)", "https://idp.example.test/saml/metadata", False, "the identity provider's SAML entity id (a URI); null for google and microsoft")}},
    "sign_in_approval": {"src": "round 3: three integers, one equal to number_shown (security-roles.md)", "set": {
        "choices": ("z.array(z.number().int().min(10).max(99)).length(3)", [12, 47, 83], True, "three integers 10 to 99, one equal to number_shown")}},
    # ---- dashboards: svc-reports (dashboards.md section 5) ----
    "export_run": {"src": "svc-reports", "set": {
        "scheduled_export_id": ('idOf("sxp")', "sxp_demo01", False, "null for a one-off download"),
        "due_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", False, "unique with scheduled_export_id")}},
    "export_target": {"src": "svc-reports", "set": {
        "kind": ('z.enum(["sftp", "bucket"])', "sftp", True, ""),
        "secret": (S, "ciphertext-demo", True, "encrypted, never returned (security-roles.md SEC-64)"),
        "secret_last4": ("z.string().min(1).max(4)", "AB12", True, "the last 4 characters, shown"),
        "last_tested_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", False, "null until the first test"),
        "last_test_result": (T, "ok", False, "null until the first test")}},
    "scheduled_export": {"src": "svc-reports", "set": {
        "entity_id": ("EntityId", "ent_demo01", False, "null = all entities in scope"),
        "report_id": ('idOf("rpt")', "rpt_demo01", False, "for a report export"),
        "dataset": (S, "movements", False, "a dataset key; null for a report export"),
        "format": ('z.enum(["csv"])', "csv", True, "")}},
    "insight": {"src": "svc-reports", "set": {"entity_id": ("EntityId", "ent_demo01", False, "")}},
    # ---- mobile-app: svc-mobile-home ----
    "capture": {"src": "svc-mobile-home (CORE-SEAMS-V2 table)", "set": {
        "file_key": (S, "captures/demo01.jpg", True, "the photo in storage")}},
    # ---- bill-pay ----
    "profile_share": {"src": "CORE-SEAMS-V2 wave 2b (svc-bills-portal)", "drop": ["created_by_portal_person_id"], "set": {
        "created_by": ('idOf("ptp")', "ptp_demo01", True, "the portal person who shared"),
        "token_sha256": ('z.string().regex(/^[0-9a-f]{64}$/)', "b" * 64, True, "the share link's token, hashed"),
        "what": ('z.array(z.enum(["details", "bank_account", "tax", "files"]))', ["details", "bank_account"], True,
                 "what the link shows (svc-bills-portal HR-BILL-16)")}},
    "bill_series": {"src": "the lead's relay of svc-bills-intake: active is a boolean", "set": {
        "active": ("z.boolean()", True, True, "")}},
    # ---- expenses ----
    "comment": {"src": "CORE-SEAMS-V2 wave 2b (the misread class): subject_type, mentions id[], the subscription link table",
                "drop": ["notifications", "iphone", "email", "slack", "teams", "google_chat", "api", "link"], "set": {
        "subject_type": (S, "expense", True, ""),
        "source": ('z.enum(["web", "iphone", "email", "slack", "teams", "google_chat", "api"])', "web", False, ""),
        "mentions": ("z.array(AnyId)", ["per_demo01"], True, "id[]")}},
    "mailbox_opt_out": {"src": "expenses.md:345 (svc-expenses)", "set": {
        "email": ("Email", "person@example.test", True, ""),
        "added_by": ("PersonId", "per_demo01", False, "")}},
    "reminder_pause": {"src": "expenses.md:351 (svc-expenses)", "set": {
        "person_id": ('idOf("per")', "per_demo01", True, ""),
        "from": ("IsoDate", "2026-11-17", True, ""),
        "until": ("IsoDate", "2026-11-30", True, "")}},
    "handbook": {"src": "expenses.md:348 (svc-expenses): state is one enum", "drop": ["published", "unpublished"], "set": {
        "state": ('z.enum(["draft", "published", "unpublished"])', "draft", True, "")}},
    # ---- cash-forecast: svc-cash ----
    "cash_alert": {"src": "svc-cash (HR-CASH-16)", "set": {
        "seen": ("SignedMoney", {"cents": 120000, "currency": "EUR", "sign": "negative"}, True, "the balance seen: below zero is negative")}},
    # ---- reimbursements: svc-pay-backs ----
    "pay_back_group": {"src": "reimbursements.md:322", "set": {
        "name": (S, "Client visit Liege", True, ""),
        "name_source": ('z.enum(["person", "ai"])', "person", True, ""),
        "person_id": ('idOf("per")', "per_demo01", True, "")}},
    # ---- procurement and budgets: svc-purchasing ----
    "purchase_request_line": {"src": "CORE-SEAMS-V2 later additions: request_id is a purchase_request (prq_), never version 1's request", "set": {
        "request_id": ('idOf("prq")', "prq_demo01", True, "")}},
    "sourcing_event": {"src": "CORE-SEAMS-V2 later additions (svc-purchasing)", "set": {
        "request_id": ('idOf("prq")', "prq_demo01", False, "the sourcing request it serves"),
        "name": (S, "Projectors 2027", True, ""),
        "questions": ("JsonValue", [], True, "jsonb: the questions of each section")}},
    "sourcing_reply": {"src": "CORE-SEAMS-V2 later additions (svc-purchasing)", "set": {
        "invited_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")}},
    "spend_program": {"src": "CORE-SEAMS-V2 later additions (svc-purchasing)", "set": {
        "kind": ('z.enum(["standard", "pay_back_only", "purchase_order"])', "standard", True, "")}},
    # ---- extension: svc-intake ----
    "intake_address": {"src": "svc-intake (extension.md:219)", "drop": ["opt", "bookings", "invoices"], "set": {
        "entity_id": ("EntityId", "ent_demo01", False, "null = the organisation's shared address of BILL-01"),
        "purpose": ('z.enum(["bills", "receipts", "pay_backs", "contracts", "bookings", "invoices"])', "bills", True, ""),
        "state": ('z.enum(["waiting_first_mail", "receiving", "stopped"])', "waiting_first_mail", True, ""),
        "first_seen_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", False, "")}},
    "client_install": {"src": "svc-intake", "set": {"version": ("z.string().min(1).max(40)", "1.0.0", True, "text req `1.0.0`")}},
    # ---- developer-platform: svc-developer ----
    "auth_code": {"src": "svc-developer", "set": {
        "app_id": ('idOf("dap")', "dap_demo01", True, ""),
        "person_id": ('idOf("per")', "per_demo01", True, ""),
        "redirect_uri": ("z.url()", "https://example.test/callback", True, ""),
        "scopes": (f"z.array({S})", ["bills.read"], True, ""),
        "access": ('z.enum(["full", "read_only"])', "read_only", True, ""),
        "state": (S, "state-demo", True, ""),
        "expires_at": ("IsoDateTime", "2026-11-17T09:17:00+01:00", True, "5 minutes")}},
    "webhook": {"src": "svc-developer", "set": {
        "secret_encrypted": (S, "ciphertext-demo", True, "encrypted, never returned (text: the generator has no bytea kind)"),
        "state": ('z.enum(["pending_verification", "active", "inactive"])', "pending_verification", True, "")}},
    "webhook_delivery": {"src": "svc-developer", "set": {
        "webhook_id": ('idOf("whk")', "whk_demo01", True, ""),
        "event_id": ('idOf("whe")', "whe_demo01", True, ""),
        "attempt": ("z.number().int().min(1).max(10)", 1, True, "1 to 10"),
        "status_code": ("z.number().int().min(0)", 200, False, "null on timeout"),
        "duration_ms": ("z.number().int().min(0)", 120, False, "")}},
    "webhook_event": {"src": "svc-developer", "set": {
        "type": (S, "bill.approved", True, ""),
        "object": ("JsonValue", {}, True, "jsonb, the record as its read request answers it"),
        "created_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")}},
    "custom_table": {"src": "svc-developer", "set": {
        "api_name": (S, "project_codes", True, "unique per organisation"),
        "label": (S, "Project codes", True, "")}},
    "custom_column": {"src": "svc-developer", "set": {
        "table_id": ('idOf("ctb")', "ctb_demo01", True, ""),
        "api_name": (S, "code", True, "unique per table")}},
    "custom_row": {"src": "svc-developer", "set": {"table_id": ('idOf("ctb")', "ctb_demo01", True, "")}},
    "app_listing": {"src": "svc-developer", "set": {
        "app_id": ('idOf("dap")', "dap_demo01", True, ""),
        "security_contact_email": ("Email", "security@example.test", False, "")}},
    "dev_task": {"src": "svc-developer", "set": {
        "kind": (S, "invite_people", True, ""),
        "created_by_token": ('idOf("dtk")', "dtk_demo01", False, "")}},
    "trusted_issuer": {"src": "svc-developer", "set": {
        "issuer_url": ("z.url()", "https://issuer.example.test", True, "https"),
        "added_by": ("PersonId", "per_demo01", True, ""),
        "added_at": ("IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")}},
    "verified_domain": {"src": "svc-developer", "set": {
        "domain": (S, "example.test", True, ""),
        "txt_value": (S, "tramp-verify=demo", True, "")}},
}

ADD = {
    "ai_cost_setting": {"area": "ai-cost", "prefix": None, "key": ["organisation_id"],
        "src": "svc-ai-cost seam 10 (ai-cost.md section 7 and its settings request): one row per organisation; no row = the defaults",
        "fields": [
            ("default_thresholds", "z.array(z.number().int().min(1).max(100))", [50, 75, 100], True, "percent; 100 is always kept"),
            ("spike_baseline_days", "z.number().int().min(1).max(365)", 28, True, ""),
            ("spike_min_days", "z.number().int().min(1).max(365)", 7, True, ""),
            ("spike_multiple", "z.number().min(1)", 3.0, True, "times the person's usual day"),
            ("spike_department_multiple", "z.number().min(1)", 2.0, True, "times the department's median day"),
            ("spike_min_cost", "Money", {"cents": 1000, "currency": "EUR"}, True, ""),
            ("spike_inactive_days", "z.number().int().min(1).max(365)", 15, True, ""),
            ("briefing_day", 'z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])', "monday", True, ""),
            ("summary_size", "z.number().int().min(1).max(100)", 10, True, "spikes in the weekly summary"),
            ("version", "z.number().int().min(1)", 1, True, "+1 at each change (the request's conflict check)"),
            ("updated_by", "PersonId", "per_demo01", True, ""),
            ("updated_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")]},
    "passkey": {"area": "security-roles", "prefix": "pky", "src": "round 3 (the lead's list): a passkey of SEC-09, beside Better Auth's tables (security-roles.md:346)",
        "fields": [
            ("person_id", 'idOf("per")', "per_demo01", True, ""),
            ("credential_id", "z.string().min(1).max(1024)", "Y3JlZGVudGlhbC1kZW1v", True, "the authenticator's credential id (base64url), unique"),
            ("public_key", "z.string().min(1)", "cHVibGljLWtleS1kZW1v", True, "the credential's public key (base64)"),
            ("counter", "z.number().int().min(0)", 0, True, "the signature counter"),
            ("transports", "z.array(z.string().min(1))", ["internal"], True, "text[]: usb, nfc, ble, internal, hybrid"),
            ("name", "z.string().min(1).max(60)", "MacBook Touch ID", True, "the person's name for it (W3)"),
            ("created_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, ""),
            ("last_used_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, "")]},
    "pending_sign_in": {"area": "security-roles", "prefix": None, "key": ["token_sha256"], "src": "svc-security-sign-in fixture pending-tables.sql",
        "fields": [
            ("token_sha256", 'z.string().regex(/^[0-9a-f]{64}$/)', "c" * 64, True, "the store's key"),
            ("person_id", 'idOf("per")', "per_demo01", True, ""),
            ("method", S, "email_code", True, ""),
            ("device_hash", S, "hash-demo", False, ""),
            ("device", S, "Chrome on Mac", True, ""),
            ("ip", S, "192.0.2.10", True, ""),
            ("expires_at", "IsoDateTime", "2026-11-17T09:22:00+01:00", True, ""),
            ("wrong_codes", "z.number().int().min(0)", 0, True, ""),
            ("locked_until", "IsoDateTime", "2026-11-17T09:27:00+01:00", False, ""),
            ("code_sha256", 'z.string().regex(/^[0-9a-f]{64}$/)', "d" * 64, False, "the emailed second-step code, hashed"),
            ("code_expires_at", "IsoDateTime", "2026-11-17T09:22:00+01:00", False, "")]},
    "person_role": {"area": "security-roles", "prefix": None, "key": ["person_id", "role_id"],
        "src": "security-roles.md:354 (link `person_role(person_id, role_id, entity_ids)`; seed-v2 EXP-1.1, EXP-1.4, PAY-1.3, SYNC-2.1)",
        "fields": [("person_id", 'idOf("per")', "per_demo01", True, ""), ("role_id", 'idOf("rol")', "rol_demo01", True, "an add-on role"),
                   ("entity_ids", 'z.array(idOf("ent"))', ["ent_demo01"], False, "null = the whole organisation; limits a custom role only")]},
    "group_person": {"area": "security-roles", "prefix": None, "key": ["group_id", "person_id"], "src": "security-roles.md:381 (link)",
        "fields": [("group_id", 'idOf("pgp")', "pgp_demo01", True, ""), ("person_id", 'idOf("per")', "per_demo01", True, "")]},
    "group_role": {"area": "security-roles", "prefix": None, "key": ["group_id", "role_id"], "src": "security-roles.md:381 (link)",
        "fields": [("group_id", 'idOf("pgp")', "pgp_demo01", True, ""), ("role_id", 'idOf("rol")', "rol_demo01", True, "")]},
    "expense_attendee": {"area": "expenses", "prefix": None, "key": ["expense_id", "attendee_id"], "src": "expenses.md:340 (link)",
        "fields": [("expense_id", 'idOf("exp")', "exp_demo01", True, ""), ("attendee_id", 'idOf("att")', "att_demo01", True, "")]},
    "pay_back_attendee": {"area": "reimbursements", "prefix": None, "key": ["pay_back_id", "attendee_id"], "src": "reimbursements.md:324 (link)",
        "fields": [("pay_back_id", 'idOf("pb")', "pb_demo01", True, ""), ("attendee_id", 'idOf("att")', "att_demo01", True, "")]},
    "comment_subscription": {"area": "expenses", "prefix": None, "key": ["subject_id", "person_id"],
        "src": "expenses.md:347 (link `subscription(subject_id, person_id, state)`; named comment_subscription: notifications.md owns `subscription`)",
        "fields": [("subject_type", S, "expense", True, ""), ("subject_id", "AnyId", "exp_demo01", True, ""),
                   ("person_id", 'idOf("per")', "per_demo01", True, ""),
                   ("state", 'z.enum(["subscribed", "unsubscribed"])', "subscribed", True, "")]},
    "portal_session": {"area": "bill-pay", "prefix": None, "key": ["token_sha256"], "no_org": True,
        "src": "CORE-SEAMS-V2 wave 2b (svc-bills-portal); fields proposed by schema-seams-v2 (bill-pay.md:469), no organisation: one email may serve payers in several",
        "fields": [
            ("token_sha256", 'z.string().regex(/^[0-9a-f]{64}$/)', "e" * 64, True, "the session token, hashed"),
            ("email", "Email", "billing@example.test", True, ""),
            ("portal_person_ids", 'z.array(idOf("ptp"))', ["ptp_demo01"], True, ""),
            ("supplier_ids", 'z.array(idOf("sup"))', ["sup_demo01"], True, ""),
            ("expires_at", "IsoDateTime", "2026-11-24T09:12:00+01:00", True, ""),
            ("revoked_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", False, ""),
            ("created_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, "")]},
    "punchout_session": {"area": "procurement", "prefix": "pch",
        "src": "CORE-SEAMS-V2 later additions (svc-purchasing); fields agreed with svc-purchasing (procurement.md:332-333): no secret column, the return's HMAC key is derived per session",
        "fields": [
            ("entity_id", "EntityId", "ent_demo01", True, ""),
            ("catalog_id", 'idOf("cat")', "cat_demo01", True, ""),
            ("person_id", 'idOf("per")', "per_demo01", True, "who shops"),
            ("state", 'z.enum(["open", "returned", "expired"])', "open", True, ""),
            ("request_id", 'idOf("prq")', "prq_demo01", False, "the draft request the return made"),
            ("expires_at", "IsoDateTime", "2026-11-17T10:12:00+01:00", True, ""),
            ("created_at", "IsoDateTime", "2026-11-17T09:12:00+01:00", True, ""),
            ("returned_at", "IsoDateTime", "2026-11-17T09:42:00+01:00", False, "")]},
}
