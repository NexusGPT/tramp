import { useMemo, useState } from "react";
import { Button, IconButton } from "../Button/Button";
import { DataTable } from "../DataTable/DataTable";
import { TableOption } from "../DataTable/TableBar";
import { NameCell } from "../DataTable/NameCell";
import { matchesSearch } from "../DataTable/search";
import type { Column, FilterChip } from "../DataTable/types";
import { FigureRow } from "../FigureRow/FigureRow";
import { Money } from "../Money/Money";
import { PageHead } from "../PageHead/PageHead";
import { StatusWord } from "../StatusWord/StatusWord";
import { BILLS, eur, sumCents, type BillView, type DemoBill } from "./demo";

const COLUMNS: readonly Column<DemoBill>[] = [
  { key: "supplier", label: "Supplier", icon: "type", width: "minmax(0,2.4fr)", render: (b) => <NameCell initials={b.initials} name={b.supplier} sub={b.number} /> },
  { key: "came", label: "Came in", icon: "cal", width: "minmax(0,1.2fr)", render: (b) => <span className="tk-g-muted">{b.cameIn}</span> },
  { key: "due", label: "Due", icon: "cal", width: "112px", sortable: true, render: (b) => b.due },
  { key: "amount", label: "Amount", icon: "hash", align: "end", width: "140px", sortable: true, render: (b) => <Money value={b.amount} /> },
  { key: "reading", label: "Reading", icon: "circd", width: "minmax(0,1.3fr)", render: (b) => <StatusWord tone={b.tone}>{b.reading}</StatusWord> },
];

type SortKey = "due" | "amount";

/** Bills of Aurore (drawn screen bill-4-1): the figure row and the Ramp-style table at work. */
export function BillsSection({ onEditView, onOpenBill }: { onEditView: () => void; onOpenBill: (bill: DemoBill) => void }) {
  const [view, setView] = useState<BillView>("drafts");
  const [query, setQuery] = useState("");
  const [chips, setChips] = useState<readonly FilterChip[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "due", direction: "desc" });
  const [grouped, setGrouped] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const rows = useMemo(() => {
    const inView = BILLS.filter((b) => view === "all" || b.view === view);
    const found = inView.filter((b) => matchesSearch(query, b.supplier, b.number, b.reading, ...chips.map((c) => c.value)));
    const sign = sort.direction === "asc" ? 1 : -1;
    return [...found].sort((a, b) => sign * (sort.key === "due" ? a.dueDay - b.dueDay : a.amount.cents - b.amount.cents));
  }, [view, query, chips, sort]);

  const groups = grouped
    ? (["wait", "ok"] as const)
        .map((tone) => ({ tone, rows: rows.filter((r) => r.tone === tone) }))
        .filter((g) => g.rows.length)
        .map((g) => ({ key: g.tone, label: g.tone === "wait" ? "To check" : "Ready", meta: `${g.rows.length}`, total: <Money value={sumCents(g.rows)} />, rows: g.rows }))
    : undefined;

  const toggle = (k: string) => setSelected((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const count = (v: BillView) => BILLS.filter((b) => v === "all" || b.view === v).length;

  return (
    <div className="tk-g-page">
      <PageHead
        path={[{ label: "Aurore", href: "#" }]}
        title="Bills"
        actions={<><Button variant="ghost" icon="mail">Bills address</Button><Button variant="primary">Add bill</Button></>}
      />
      <FigureRow
        label="Bills of Aurore in figures"
        columns="1.2fr 1fr 1fr"
        figures={[
          { label: "To pay", value: <Money value={eur(509456)} size="xl" />, note: "3 bills · first due 20 Nov" },
          { label: "To approve", value: <Money value={eur(163346)} size="l" split={false} />, note: "1 bill · step 1 of 2" },
          { label: "Drafts", value: <Money value={eur(511215)} size="l" split={false} />, note: "5 bills to check and submit" },
        ]}
      />
      <DataTable
        label="Bills of Aurore"
        idBase="g-bills"
        columns={COLUMNS}
        rowKey={(b) => b.id}
        rowName={(b) => `${b.supplier}, ${b.number}`}
        state={{ status: "ready", rows: groups ? undefined : rows, groups }}
        views={{
          items: [{ id: "all", label: "All", count: count("all") }, { id: "drafts", label: "Drafts", count: count("drafts") }, { id: "approve", label: "To approve", count: count("approve") }],
          value: view,
          onChange: setView,
          onSave: () => setChips([{ id: "view", label: "View", value: "Saved" }]),
        }}
        search={{ query, onQuery: setQuery, chips, onRemoveChip: (id) => setChips((c) => c.filter((x) => x.id !== id)), label: "Search bills" }}
        options={<>
          <TableOption icon="layers" label="Group" value={grouped ? "Reading" : "None"} onClick={() => setGrouped((g) => !g)} />
          <TableOption icon="sort" label="Sort" value={sort.key === "due" ? (sort.direction === "desc" ? "Latest due first" : "Soonest due first") : sort.direction === "desc" ? "Largest first" : "Smallest first"} onClick={() => setSort((s) => ({ key: s.key, direction: s.direction === "asc" ? "desc" : "asc" }))} />
          <IconButton icon="cols" label="Columns" onClick={onEditView} />
          <TableOption value="Edit view" menu onClick={onEditView} />
        </>}
        sort={{ key: sort.key, direction: sort.direction, onSort: (k) => setSort((s) => ({ key: k as SortKey, direction: s.key === k && s.direction === "desc" ? "asc" : "desc" })) }}
        selection={{ selected, onToggle: toggle, onToggleAll: (keys) => setSelected((s) => (keys.every((k) => s.has(k)) ? new Set() : new Set(keys))) }}
        onOpen={onOpenBill}
        onRowMenu={onOpenBill}
        footer={{ start: `${rows.length} ${rows.length === 1 ? "bill" : "bills"}${selected.size ? ` · ${selected.size} ticked` : ""}`, end: <>Total <b>{<Money value={sumCents(rows)} split={false} />}</b></> }}
        empty={{ title: "No bill matches", text: "Clear the search to see every bill of this view." }}
      />
    </div>
  );
}
