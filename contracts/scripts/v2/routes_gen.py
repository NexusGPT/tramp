"""Generate contracts/src/v2/route-table.ts from section 6 "Requests" of the 23 area files in docs/spec/.

One row per request: method, path, operationId, area, route file, auth, action, success status, and the spec's
In / Out / Errors text. Shorthand rows (`GET`/`PUT /x`, `· PATCH /{id}`, `…/{id}/rotate`, `[/{id}]`) are expanded
one method per route; the few rows no rule reads right are fixed in OVERRIDE (each with its spec row quoted).
Run from the repository root: python3 contracts/scripts/v2/routes_gen.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[3]
SPEC = ROOT / "docs" / "spec"
OUT = ROOT / "contracts" / "src" / "v2" / "route-table.ts"
REPORT = pathlib.Path(__file__).resolve().parent / "routes-report.json"
M = r"(?:GET|POST|PUT|PATCH|DELETE)"
ABS = re.compile(r"^/(v\d|scim|dev|oauth|\.well-known|payments|files|portal|mcp|webhooks|public|auth|intake|ext)\b")

AREA_FILE = {
    "accounting-coding": "v2-coding", "accounting-sync": "v2-sync", "ai-agents": "v2-ai-helpers", "ai-cost": "v2-ai-cost",
    "approvals": "v2-approvals", "budgets": "v2-budgets", "cash-forecast": "v2-cash", "dashboards": "v2-reports",
    "developer-platform": "v2-developer", "expenses": "v2-expenses", "extension": "v2-intake", "mobile-app": "v2-mobile-home",
    "month-end-close": "v2-close", "multi-entity": "v2-entities", "notifications": "v2-notices", "procurement": "v2-purchasing",
    "receivables": "v2-invoices", "reimbursements": "v2-pay-backs", "sheets": "v2-sheets", "travel": "v2-travel",
    "vendors": "v2-suppliers",
}


def file_of(area, path, name):
    if area == "bill-pay":
        if "/portal/" in path:
            return "v2-bills-portal"
        if re.search(r"payment|/pay\b|/pay-|batch|bill-runs|credits|/runs|remittance|direct-debit|card-payments|paid", path + " " + name, re.I):
            return "v2-bills-pay"
        return "v2-bills-intake"
    if area == "security-roles":
        if re.search(r"/auth/|/me/authenticators|/me/passkeys|/me/devices|/security/|/sign-ins?\b|/sign-in-approvals|/email-domains|/trusted-devices|/sessions|/step-up|/sso|/scim/v2", path):
            return "v2-security-sign-in"
        if re.search(r"/activity|/event-log|/audit|/security-log|/exports/activity|/me/activity", path):
            return "v2-security-activity"
        return "v2-security-roles"
    return AREA_FILE[area]


# Rows whose shorthand no rule reads right: (area, first 50 chars of the route cell) -> explicit routes.
OVERRIDE = {
    ("dashboards", "`POST /v1/export-targets/{targetId}/test` · `DELETE`"): [("POST", "/v1/export-targets/{targetId}/test"), ("DELETE", "/v1/export-targets/{targetId}")],
    ("approvals", "`POST /v1/delegations/{delegationId}/skip`, `/unskip"): [("POST", "/v1/delegations/{delegationId}/skip"), ("POST", "/v1/delegations/{delegationId}/unskip"), ("DELETE", "/v1/delegations/{delegationId}")],
    ("procurement", "`GET`, `POST`, `PATCH /v1/catalogs[...]`, `.../items"): [("GET", "/v1/catalogs"), ("POST", "/v1/catalogs"), ("PATCH", "/v1/catalogs/{catalogId}"), ("GET", "/v1/catalogs/{catalogId}/items"), ("POST", "/v1/catalogs/{catalogId}/items"), ("PATCH", "/v1/catalogs/{catalogId}/items/{itemId}")],
    ("cash-forecast", "`GET` / `POST` / `PATCH` / `DELETE /v1/cash/categor"): [("GET", "/v1/cash/categories"), ("POST", "/v1/cash/categories"), ("PATCH", "/v1/cash/categories/{categoryId}"), ("DELETE", "/v1/cash/categories/{categoryId}")],
}


def cells(line):
    out, cur, tick = [], "", False
    body = line.strip()[1:]
    if body.endswith("|"):
        body = body[:-1]
    for ch in body:
        if ch == "`":
            tick = not tick
        if ch == "|" and not tick:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    out.append(cur.strip())
    return out


def section6(area):
    t = (SPEC / f"{area}.md").read_text(encoding="utf-8")
    i = t.index("## 6. Requests")
    j = t.find("\n## 7", i)
    return t[i: j if j > 0 else len(t)]


def join_rel(base, rel):
    rel = rel.strip()
    if rel.startswith(("…/", ".../")):
        suffix = rel.split("/", 1)[1]
        first = suffix.split("/")[0]
        segs = base.split("/")
        if first in segs:
            k = len(segs) - 1 - segs[::-1].index(first)
            return "/".join(segs[:k]) + "/" + suffix
        return base.rstrip("/") + "/" + suffix
    if rel.startswith("/{"):
        return base.rstrip("/") + rel
    return base.rstrip("/").rsplit("/", 1)[0] + rel


# "`/a/collection` / `step`" reads as a child path only for these (security-roles.md:486); else the step is a sibling
CHILD_STEP_OF = {"authenticators": {"confirm"}}


def expand(cell):
    """-> list of (method, path) from a route cell."""
    spans = [(m.start(), m.end(), m.group(1)) for m in re.finditer(r"`([^`]+)`", cell)]
    out, pending, last_path, prev_end = [], [], None, 0
    base_path = None
    pending_sep = ""
    for start, end, s in spans:
        sep = cell[prev_end:start]
        prev_end = end
        s = s.strip()
        m = re.match(rf"^({M}(?:\s*/\s*{M})*)\s*(.*)$", s)
        if m:
            methods = re.findall(M, m.group(1))
            path = m.group(2).strip() or None
        elif s.startswith(("/", "…/", ".../")):
            methods, path = [], s
        elif re.fullmatch(r"[a-z][a-z0-9-]*", s) and last_path is not None and "/" in sep:
            # "`POST /v1/auth/passkey/options` / `verify`": a sibling last segment of the path before (schema-seams-v3:
            # passkeyVerify was missing and passkeyOptions was named createOption)
            # a step on a collection is a child ("`POST /v1/me/authenticators` / `confirm`": confirm one being added)
            child = last_path.rsplit("/", 1)[1] in CHILD_STEP_OF and s in CHILD_STEP_OF[last_path.rsplit("/", 1)[1]]
            methods, path = [], (last_path + "/" + s) if child else last_path.rsplit("/", 1)[0] + "/" + s
        else:
            continue
        if pending and pending_sep_is_same(sep) and last_path is not None:
            out += [(pm, last_path) for pm in pending]
            pending = []
        if path is None:
            pending += methods
            pending_sep = sep
            continue
        path = path.split("?")[0].strip()
        if not ABS.match(path) and (base_path or last_path) is not None:
            path = join_rel(base_path or last_path, path)
        elif ABS.match(path) and base_path is None:
            base_path = re.sub(r"\[[^\]]*\]", "", path)
        allm = pending + methods
        pending = []
        if not allm and out:
            allm = [out[-1][0]]
        opt = re.search(r"\[(/\{[^}]+\})\]", path)
        if opt:
            base, full = path.replace(opt.group(0), ""), path.replace(opt.group(0), opt.group(1))
            for mm in allm:
                out.append((mm, base if mm in ("GET", "POST") else full))
            last_path = base
        else:
            for mm in allm:
                out.append((mm, path))
            last_path = path
    if pending and last_path is not None:
        out += [(pm, last_path) for pm in pending]
    return out


def pending_sep_is_same(sep):
    return "·" in sep or ";" in sep


VERB_OK = re.compile(r"^[a-z][A-Za-z0-9]+$")


def names_of(cell, n):
    c = re.sub(r"\(([^)]*)\)", "", cell).replace("`", "")
    parts = [p.strip() for p in re.split(r"\s*(?:·|,|;)\s*|\s+/\s+", c) if p.strip()]
    out = []
    for p in parts:
        if "/" in p and " " not in p:
            bits = p.split("/")
            last = bits[-1]
            m = re.match(r"^([a-z]+)(.*)$", last)
            if m and m.group(2):
                out += [b + m.group(2) if VERB_OK.match(b + m.group(2)) and b.islower() else b for b in bits[:-1]] + [last]
                continue
        out.append(p)
    out = [o for o in out if VERB_OK.match(o)]
    return out if len(out) == n else None


STOPWORDS = {"for", "all", "one", "own", "writes", "or", "only", "the", "and", "of", "a", "with", "by", "session", "open", "key",
             "step", "up", "scopes", "keys", "developer", "interface", "yes", "no", "none", "as", "its", "owner", "token", "portal",
             "scim", "plus", "on", "put", "same", "if", "any", "table", "s", "read_", "each", "person", "people", "everyone",
             "signed", "in", "to", "at", "from", "role", "roles", "admin", "an", "is", "be", "it", "their", "item", "items",
             "reviewer", "employee", "who", "may", "call", "proposed", "with_", "not", "used", "defined", "here", "else",
             "spender", "approver", "the_", "manager", "creator", "lead", "finance", "accountant", "member", "bearer", "dev",
             "public", "unless", "when", "then", "also", "but", "that", "this", "these", "those", "new", "write", "writing"}


def actions_of(cell):
    bare = cell.replace("`", "").strip()
    if re.fullmatch(r"[a-z]{4,}", bare) and bare not in STOPWORDS:
        return [bare]
    c = re.sub(r"\([^)]*\)", "", cell)
    toks = re.findall(r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*", c)
    acts = []
    for t in toks:
        if t in STOPWORDS or (len(t) < 4 and t != "code"):
            continue
        if "_" in t or t in ("read", "code", "comment"):
            if t not in acts:
                acts.append(t)
    return acts


def gen_name(method, path):
    segs = [s for s in path.split("/") if s and s not in ("v1", "v2", "dev", "scim")]
    statics = [s for s in segs if not s.startswith("{")]
    item = segs and segs[-1].startswith("{")
    last = statics[-1] if statics else "root"
    pas = "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_.]", last) if w)
    sing = re.sub(r"ies$", "y", pas) if pas.endswith("ies") else (pas[:-1] if pas.endswith("s") and not pas.endswith("ss") else pas)
    prev_static = statics[-2] if len(statics) > 1 else ""
    prev_pas = "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_.]", prev_static) if w)
    prev_sing = prev_pas[:-1] if prev_pas.endswith("s") and not prev_pas.endswith("ss") else prev_pas
    action_path = len(segs) >= 2 and segs[-2].startswith("{") and not item
    if method == "GET":
        return ("get" + sing) if item else ("list" + pas if pas.endswith("s") else "get" + pas)
    if method == "DELETE":
        return "delete" + (sing if item else pas)
    if method == "PATCH":
        return "update" + (sing if item else pas)
    if method == "PUT":
        return "set" + (sing if item else pas)
    if action_path:
        return last.split("-")[0] + "".join(w[:1].upper() + w[1:] for w in last.split("-")[1:]) + prev_sing
    return ("create" + sing) if not item else ("post" + sing)


def auth_of(auth_cell, action_cell, path):
    a = (auth_cell or "").lower()
    b = (action_cell or "").lower()
    if path.startswith("/scim/"):
        return "scim"
    if re.fullmatch(r"\s*`?[a-z_]+:(read|write)`?\s*", b):
        return "dev_token"
    if a.strip().startswith("pending"):
        return "pending"
    if path.startswith("/dev/"):
        return "dev_token"
    if "portal session" in a or "portal session" in b:
        return "portal"
    if re.search(r"^\s*open\b", a) or re.search(r"^\s*`?open\b", b):
        return "open"
    if a.startswith("scim"):
        return "scim"
    if re.search(r"\bkey\b|dev_token|bearer", a) and "session" not in a:
        return "dev_token"
    return "session"


def status_of(method, name):
    if method == "POST" and re.match(r"^(create|add|new|upload|import|invite|issue|start|register|save|request|submit)", name) and not name.startswith(("submitExpenses",)):
        return 201
    return 200


def v1_keys():
    t = (ROOT / "contracts" / "src" / "routes.ts").read_text(encoding="utf-8")
    return set(f"{m} {p}" for m, p in re.findall(r'method: "([A-Z]+)", path: "([^"]+)"', t)), set(re.findall(r'operationId: "([A-Za-z0-9]+)"', t))


def norm(path):
    return re.sub(r"\{[^}]*\}", "{}", path)


OWN = "own records only"
SCOPE_FIX = {"answerOutsideStep": "approvals:write", "setOutsideStatus": "approvals:write", "uploadOutsideDocument": "approvals:write"}
RIGHTS_FIX = {
    "createFieldOptionFilterRule": ("manage_accounting", "interface route: token scope accounting:write (accounting-sync.md:330)"),
    "deleteFieldOptionFilterRules": ("manage_accounting", "interface route: token scope accounting:write (accounting-sync.md:330)"),
    "revokeAiTool": ("read", f"{OWN}; manage_developer for every link (ai-agents.md:468)"),
    "listAiTools": ("read", f"{OWN}; manage_developer for every link (ai-agents.md:468)"),
    "exportItems": ("read", "the accountant's Just download and Preview (accounting-sync.md:161, :291); marking exported rows synced needs the sync right"),
    "giveFeedback": ("read", f"{OWN}: feedback on a proposal shown to the person (ai-agents.md:451)"),
    "startConversation": ("read", "read_reports for the reports assistant (ai-agents.md:454)"),
    "remindApprover": ("read", "bill-pay.md:444 names read: anyone who reads the bill, once per 24 hours"),
    "refreshCashForecast": ("read_cash", "cash-forecast.md:304 names read_cash: it recomputes, it moves no money"),
    "evalExcelFormula": ("read", "dashboards.md:478 names read: it computes, it stores nothing"),
    "drillReport": ("read_reports", "dashboards.md:456: it stores nothing"),
    "exportReport": ("read_reports", "dashboards.md:457: a file of what the person may read"),
    "runReport": ("read_reports", "dashboards.md section 6: it stores nothing"),
    "removeShare": ("read_reports", f"{OWN}: the sharer or the recipient (dashboards.md:462)"),
    "suggestTableFilters": ("read", "dashboards.md:463 names read: it suggests, it stores nothing"),
    "createView": ("read", f"{OWN}: the person's saved views (dashboards.md:467)"),
    "updateView": ("read", f"{OWN}: the person's saved views (dashboards.md:468)"),
    "deleteView": ("read", f"{OWN}: the person's saved views (dashboards.md:468)"),
    "suggestApp": ("read", "developer-platform.md:375 names read: a suggestion to tramp"),
    "setCommentSubscription": ("read", f"{OWN}: the person's own subscription (expenses.md:409)"),
    "exportReceipts": ("read", f"{OWN}: the receipts the person may read (expenses.md:389)"),
    "saveHandbook": ("manage_policy", None),
    "publishHandbook": ("manage_policy", None),
    "ackHandbook": ("submit_expense", f"{OWN}: the person's own acknowledgement (expenses.md:399)"),
    "updateNoticePreferences": ("read", f"{OWN} (notifications.md:443)"),
    "sendTestNotice": ("read", f"{OWN}: a test to the person's own channel (notifications.md:444)"),
    "addSenderAddress": ("read", f"{OWN} (notifications.md:455)"),
    "removeSenderAddress": ("read", f"{OWN} (notifications.md:457)"),
    "verifySenderAddress": ("read", f"{OWN} (notifications.md:456)"),
    "markNoticesRead": ("read", f"{OWN}: the person's own notices (notifications.md:441)"),
    "createCreditNote": ("credit_invoice", None),
    "listCreditNotes": ("read_invoice", None),
    "getCreditNote": ("read_invoice", None),
    "checkWorkbook": ("read_sheet", "sheets.md:331 names read_sheet: it reads the workbook and stores findings only"),
    "refreshWorkbookLink": ("read_sheet", "sheets.md:322 names read_sheet: rows as of now, for this viewer"),
    "writeRenewalBrief": ("read", "vendors.md:381 names read: it writes a brief, no record"),
    "requestLimitIncrease": ("request_limit", "members on their own limits; manage_limit for a one-time increase (budgets.md:436)"),
    "linkToLimit": ("request_limit", "on own items; manage_limit for any (budgets.md:437)"),
    "listProgramGroups": ("read_limit", "budgets.md:454: manage_program to write, read_limit to read"),
}


def main():
    areas = sorted(p.stem for p in SPEC.glob("*.md") if not p.name.startswith("0"))
    v1k, v1ops = v1_keys()
    v1shape = {k.split(" ")[0] + " " + norm(k.split(" ", 1)[1]) for k in v1k}
    rows, skipped = [], []
    used_overrides = set()
    for area in areas:
        header = None
        for line in section6(area).split("\n"):
            if not line.startswith("|"):
                header = None if not line.strip() else header
                continue
            c = cells(line)
            if set(c[0]) <= set("-: "):
                continue
            if c[0].lower() in ("route", "request", "method and path", "operation"):
                header = [h.lower() for h in c]
                continue
            if header is None or header[0] == "operation":
                continue
            col = lambda *keys: next((c[i] for i, h in enumerate(header) if i < len(c) and any(k in h for k in keys)), "")
            name_cell = col("operationid", "name")
            action_cell = col("action", "right", "who may call", "scope")
            auth_cell = col("auth", "public")
            over = next((v for (a, k), v in OVERRIDE.items() if a == area and c[0].startswith(k)), None)
            if over is not None:
                used_overrides.add((area, c[0][:30]))
            routes = over or expand(c[0])
            if not routes:
                skipped.append((area, c[0][:80]))
                continue
            names = names_of(name_cell, len(routes))
            acts = actions_of(action_cell)
            for i, (method, path) in enumerate(routes):
                path = path.replace("…", "").rstrip("/")
                if "[" in path or "..." in path or not path.startswith("/"):
                    skipped.append((area, f"{method} {path}"))
                    continue
                name = names[i] if names else gen_name(method, path)
                if not acts:
                    action = None
                elif len(acts) == len(routes):
                    action = acts[i]
                elif len(acts) == 2:
                    action = acts[0] if method == "GET" else acts[1]
                else:
                    action = acts[0]
                auth = auth_of(auth_cell, action_cell, path)
                if auth != "session" and auth != "dev_token":
                    action = None if auth in ("open", "portal", "scim") else action
                refers_elsewhere = bool(re.search(r"\b(of|in|as its owner|\'s routes|specified in)\b.*\.md|[a-z-]+\.md(?!:)", name_cell + " " + action_cell))
                scope = action_cell.strip("` ") if re.fullmatch(r"\s*`?[a-z_]+:(read|write)`?\s*", action_cell) else None
                rows.append({"operationId": name, "method": method, "path": path, "area": area, "file": file_of(area, path, name),
                             "auth": auth, "action": action, "status": status_of(method, name), "scope": scope,
                             "rightNote": re.sub(r"\s+", " ", action_cell.replace("`", ""))[:200] if action is None else None,
                             "input": col("in"), "output": col("out"), "errors": col("error"), "elsewhere": refers_elsewhere})
    # one row per METHOD path: the owner's row wins over a row that points at another area
    by_key = {}
    for r in rows:
        k = f"{r['method']} {norm(r['path'])}"
        if k in v1shape:
            continue
        if k in by_key and (r["elsewhere"] or not by_key[k]["elsewhere"]):
            continue
        by_key[k] = r
    final = list(by_key.values())
    # unique operation ids (v1 and v2)
    seen = set(v1ops)
    for r in final:
        base = r["operationId"]
        if base in seen:
            m = re.match(r"^([a-z]+)(.*)$", base)
            p = r["path"]
            word = "Dev" if p.startswith("/dev/") else "Scim" if p.startswith("/scim/") else None
            if word is None:
                statics = [x for x in p.split("/") if x and not x.startswith("{") and x not in ("v1", "v2")]
                first = statics[0] if statics else r["area"]
                word = "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_.]", first))
                if m and word.lower() in m.group(2).lower():
                    word = "".join(w[:1].upper() + w[1:] for w in re.split(r"[-_]", r["area"]))
            alt = (m.group(1) + word + m.group(2)) if m else base + word
            n = 2
            cand = alt
            while cand in seen:
                cand = f"{alt}{n}"
                n += 1
            r["operationId"] = cand
        seen.add(r["operationId"])
    # the rights of the write routes whose generated action was a read right (lead's ruling, round 2 of schema-seams-v2;
    # plan-v2/write-routes-with-read-rights.txt): the action each area's section 6 names; a route on which a person acts
    # only on their own records keeps `read`, and its rightNote says so
    by_name = {r["operationId"]: r for r in final}
    for name, (action, note) in RIGHTS_FIX.items():
        if name not in by_name:
            raise SystemExit(f"RIGHTS_FIX names {name}, which no route has")
        by_name[name]["action"], by_name[name]["rightNote"] = action, note
    # developer-token scopes the section 6 action cell cannot carry beside a person's right (lead's ruling, 16 Dec:
    # developer-platform.md scope row 10 approvals:write covers the outside-step requests, HR-APR-15)
    for name, scope in SCOPE_FIX.items():
        if name not in by_name:
            raise SystemExit(f"SCOPE_FIX names {name}, which no route has")
        by_name[name]["scope"] = scope
    final.sort(key=lambda r: (r["area"], r["path"], r["method"]))
    lines = ["// GENERATED by contracts/scripts/v2/routes_gen.py from section 6 of docs/spec/<area>.md. Edit the generator, not this file.",
             "",
             "/** One row per version 2 request. The In, Out and Errors text is the area file's own words. */",
             "export const V2_ROUTE_ROWS = ["]
    for r in final:
        errs = sorted(set(re.findall(r"`([a-z_]+)`", r["errors"])) & {"not_found", "not_allowed", "conflict", "invalid", "upstream_down", "needs_ai_key", "signed_out"})
        lines.append("  " + json.dumps({k: r[k] for k in ("operationId", "method", "path", "area", "file", "auth", "action", "status", "scope", "rightNote")} | {
            "input": re.sub(r"\s+", " ", r["input"])[:300], "output": re.sub(r"\s+", " ", r["output"])[:300], "errors": errs}, ensure_ascii=False) + ",")
    lines += ["] as const;", ""]
    OUT.write_text("\n".join(lines), encoding="utf-8")
    REPORT.write_text(json.dumps({"rows": len(final), "skipped": skipped}, indent=1, ensure_ascii=False), encoding="utf-8")
    from collections import Counter
    print("routes", len(final), "skipped", len(skipped))
    print(Counter(r["file"] for r in final))
    print(Counter(r["auth"] for r in final))
    for s in skipped:
        print("SKIP", s)
    print("overrides used", len(used_overrides), "of", len(OVERRIDE))


if __name__ == "__main__":
    main()
