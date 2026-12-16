import { useState } from "react";
import { Button } from "../Button/Button";
import { DataTable } from "../DataTable/DataTable";
import { NameCell } from "../DataTable/NameCell";
import type { Column } from "../DataTable/types";
import { KeyValue } from "../KeyValue/KeyValue";
import { Money } from "../Money/Money";
import { PageHead } from "../PageHead/PageHead";
import { SideLayout, SidePanel } from "../SidePanel/SidePanel";
import { StatusWord } from "../StatusWord/StatusWord";
import { EXPENSES, sumCents, type DemoExpense } from "./demo";

const COLUMNS: readonly Column<DemoExpense>[] = [
  { key: "person", label: "Person", icon: "type", width: "minmax(0,1.4fr)", render: (e) => <NameCell initials={e.initials} name={e.person} sub={e.memo} /> },
  { key: "merchant", label: "Merchant", icon: "circd", width: "minmax(0,1.2fr)", render: (e) => e.merchant },
  { key: "date", label: "Date", icon: "cal", width: "88px", render: (e) => <span className="tk-g-muted">{e.date}</span> },
  { key: "amount", label: "Amount", icon: "hash", align: "end", width: "96px", render: (e) => <Money value={e.amount} /> },
  { key: "check", label: "Check", icon: "circd", width: "minmax(0,.9fr)", render: (e) => <StatusWord tone={e.tone}>{e.check}</StatusWord> },
];

type ReviewView = "review" | "approved" | "back";

/** The expense review of Lumen (drawn screen exp-w5): a grouped table with the open row in the side panel. */
export function ReviewSection() {
  const [view, setView] = useState<ReviewView>("review");
  const [open, setOpen] = useState<string>("e1");
  const [done, setDone] = useState<Readonly<Record<string, "approved" | "back">>>({});

  const left = EXPENSES.filter((e) => !done[e.id]);
  const rows = view === "review" ? left : EXPENSES.filter((e) => done[e.id] === (view === "approved" ? "approved" : "back"));
  const groups = (["ready", "look"] as const)
    .map((g) => ({ key: g, label: g === "ready" ? "Ready to approve" : "Needs a look", rows: rows.filter((e) => e.group === g) }))
    .filter((g) => g.rows.length)
    .map((g) => ({ ...g, meta: String(g.rows.length) }));
  const current = EXPENSES.find((e) => e.id === open);
  /* A decision closes the panel; the next expense opens on its own click, so a double click never
     decides a second expense the person has not seen. */
  const decide = (d: "approved" | "back") => {
    if (!current || done[current.id]) return;
    setDone((s) => ({ ...s, [current.id]: d }));
    setOpen("");
  };

  return (
    <div className="tk-g-page">
      <PageHead path={[{ label: "Spend", href: "#" }, { label: "Expenses" }]} title="Review" actions={<Button variant="ghost">Expense rules</Button>} />
      <SideLayout
        main={
          <DataTable
            label="Expenses to review"
            idBase="g-review"
            columns={COLUMNS}
            rowKey={(e) => e.id}
            rowName={(e) => `${e.person}, ${e.merchant}`}
            state={{ status: "ready", groups }}
            views={{
              items: [
                { id: "review", label: "To review", count: left.length },
                { id: "approved", label: "Approved", count: Object.values(done).filter((d) => d === "approved").length },
                { id: "back", label: "Sent back", count: Object.values(done).filter((d) => d === "back").length },
              ],
              value: view,
              onChange: setView,
            }}
            activeKey={open}
            onOpen={(e) => setOpen(e.id)}
            footer={{ start: `${rows.length} ${rows.length === 1 ? "expense" : "expenses"}`, end: <>Total <b><Money value={sumCents(rows)} split={false} /></b></> }}
            empty={{ title: view === "review" ? "Nothing left to review" : "None yet", text: "Each expense you decide moves to its view." }}
          />
        }
        side={
          current && !done[current.id] ? (
            <SidePanel
              linked
              initials={current.initials}
              title={current.person}
              subtitle={`${current.merchant} · ${current.date}`}
              actions={<><Button variant="reject" onClick={() => decide("back")}>Send back</Button><Button variant="primary" onClick={() => decide("approved")}>Approve</Button></>}
            >
              <div>
                <Money value={current.amount} size="xl" />
                <p className="tk-g-muted">Card payment</p>
              </div>
              <KeyValue rows={current.facts} />
            </SidePanel>
          ) : (
            <SidePanel label="Open expense">
              <p className="tk-g-muted">Open an expense to see it here.</p>
            </SidePanel>
          )
        }
      />
    </div>
  );
}
