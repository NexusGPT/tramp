"""Extract the version 2 records (docs/DATA-MAP.md) and their field text (docs/spec/<area>.md section 5).

Writes contracts/scripts/v2/records.json: one entry per data-map record with its home area, prefix and
raw field rows [name, type text, required text, example]. The TypeScript is generated from that file by gen.py.
Run from the repository root: python3 contracts/scripts/v2/extract.py
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
SPEC = ROOT / "docs" / "spec"
OUT = pathlib.Path(__file__).resolve().parent / "records.json"


def cells(line):
    """Split a markdown table row on | outside backticks."""
    out, cur, tick = [], "", False
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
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


def data_map_records():
    text = (ROOT / "docs" / "DATA-MAP.md").read_text(encoding="utf-8")
    part = text[text.index("## Version 2: the new areas"):]
    rows = []
    for line in part.split("\n"):
        if not line.startswith("| `"):
            continue
        c = cells(line)
        name = c[0].strip("`")
        cites = re.findall(r"([a-z0-9-]+)\.md:(\d+)", c[1])
        rows.append({"record": name, "holds": c[1], "kind": c[2], "home": c[6], "cites": cites, "agent": c[8], "table": c[9]})
    return rows


def section(area, num):
    text = (SPEC / f"{area}.md").read_text(encoding="utf-8")
    i = text.index(f"## {num}.")
    j = text.find("\n## ", i + 5)
    return text[i: j if j > 0 else len(text)]


def split_top(text, seps=";"):
    """Split on separators outside (), [], and backticks."""
    out, cur, depth, tick = [], "", 0, False
    for ch in text:
        if ch == "`":
            tick = not tick
        elif not tick and ch in "([{":
            depth += 1
        elif not tick and ch in ")]}":
            depth = max(0, depth - 1)
        if ch in seps and depth == 0 and not tick:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


NAME_RE = re.compile(r"^`?([a-z][a-z0-9_]*)`?")


def prose_fields(text):
    """'a (int, yes); b (text); c' → rows. Also handles '`a` id req; `b` text opt'."""
    rows = []
    parts = split_top(text, ";")
    if len(parts) <= 1:
        parts = split_top(text, ",")
    for p in parts:
        p = p.strip().rstrip(".")
        if not p:
            continue
        # several names sharing one paren: "item_name, quantity_milli (int)" handled by the comma split above
        names = []
        m = re.match(r"^((?:`?[a-z][a-z0-9_]*`?(?:\s*,\s*|\s+and\s+|\s+with\s+))*`?[a-z][a-z0-9_]*`?)(.*)$", p, re.S)
        if not m:
            rows.append({"name": None, "raw": p})
            continue
        head, rest = m.group(1), m.group(2).strip()
        names = [n.strip("` ") for n in re.split(r"\s*,\s*|\s+and\s+|\s+with\s+", head) if n.strip("` ")]
        info = rest
        pm = re.match(r"^\((.*)\)(.*)$", rest, re.S)
        if pm:
            info = pm.group(1) + (" " + pm.group(2) if pm.group(2).strip() else "")
        for n in names:
            rows.append({"name": n, "type": info.strip(), "req": "", "example": "", "raw": p})
    return rows


def find_record(area, record):
    """Return (prefix, rows, how) for a record inside its area's section 5."""
    try:
        s5 = section(area, 5)
    except ValueError:
        return None
    lines = s5.split("\n")
    tick = f"`{record}`"
    # format C: | `record` (`pfx_`) | field | type | req | example |  then | | field | ...
    for i, line in enumerate(lines):
        if line.startswith(f"| {tick}"):
            c = cells(line)
            pm = re.search(r"\(`?([a-z0-9]+_)`?\)|`([a-z0-9]+_)`", c[0])
            prefix = (pm.group(1) or pm.group(2)) if pm else None
            if len(c) >= 5 and not c[1].startswith(("keep", "add")) and len(c[1]) < 80 and ("|" in line) and c[2] and len(c) == 5:
                rows = []
                for line2 in [line] + lines[i + 1:]:
                    if line2 is not line and not line2.startswith("| |"):
                        break
                    cc = cells(line2)
                    for n in [x.strip(" `") for x in cc[1].split(",")]:
                        rows.append({"name": n, "type": cc[2], "req": cc[3], "example": cc[4] if len(cc) > 4 else "", "group": cc[1], "ntype": len(cc[1].split(","))})
                return prefix, rows, "table-store"
            return prefix, prose_fields(c[1]), "row-prose"
    # format A: heading naming the record, then a Field table, bullets or prose
    head_re = re.compile(r"^#+\s+(?:[0-9.]+\s+)?(?:Uses\s+)?`?" + re.escape(record) + r"`?(?:\s|\(|,|:|$)")
    for i, line in enumerate(lines):
        if line.startswith("#") and head_re.match(line) and "uses `" not in line.lower().split(record)[0]:
            pm = re.search(r"`([a-z0-9]+_)`", line)
            prefix = pm.group(1) if pm else None
            block = []
            for line2 in lines[i + 1:]:
                if line2.startswith("#"):
                    break
                block.append(line2)
            table = [b for b in block if b.startswith("|") and not re.match(r"^\|\s*-", b)]
            if table and cells(table[0])[0].lower().startswith("field"):
                rows = []
                for b in table[1:]:
                    cc = cells(b)
                    for n in [x.strip(" `") for x in cc[0].split(",")]:
                        rows.append({"name": n, "type": cc[1] if len(cc) > 1 else "", "req": cc[2] if len(cc) > 2 else "", "example": cc[3] if len(cc) > 3 else "", "group": cc[0], "ntype": len(cc[0].split(","))})
                return prefix, rows, "heading-table"
            for b in block:
                if b.startswith(f"- {tick}:"):
                    return prefix, prose_fields(b.split(":", 1)[1]), "heading-bullet"
            prose = " ".join(b for b in block if b.strip() and not b.startswith("|"))
            return prefix, prose_fields(prose.split(". Written by")[0].split(". Example")[0]), "heading-prose"
    # a bullet anywhere: - `record` (`pfx_`): fields
    for line in lines:
        if line.startswith(f"- {tick}"):
            pm = re.search(r"\(`([a-z0-9]+_)`\)", line)
            body = line.split(":", 1)[1] if ":" in line else line
            return (pm.group(1) if pm else None), prose_fields(body), "bullet"
    return None


def main():
    recs = data_map_records()
    areas = sorted(p.stem for p in SPEC.glob("*.md") if not p.name.startswith("0"))
    out = []
    missing = []
    for r in recs:
        found = None
        tried = [a for a, _ in r["cites"]] + areas
        for area in dict.fromkeys(tried):
            if area not in areas:
                continue
            got = find_record(area, r["record"])
            if got and got[1]:
                found = (area, *got)
                break
        if not found:
            missing.append(r["record"])
            out.append({**r, "area": r["cites"][0][0] if r["cites"] else None, "prefix": None, "fields": [], "how": "none"})
            continue
        area, prefix, rows, how = found
        out.append({**r, "area": area, "prefix": prefix, "fields": rows, "how": how})
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"records {len(out)}; without fields {len(missing)}: {missing}")
    for o in out:
        print(f"{o['record']:<24} {o['area'] or '-':<20} {o['prefix'] or '-':<7} {o['how']:<15} fields={len(o['fields'])}")


if __name__ == "__main__":
    sys.exit(main())
