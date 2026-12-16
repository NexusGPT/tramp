import { useEffect, useRef, useState } from "react";
import { Button } from "../Button/Button";
import { Card, CardHead } from "../Card/Card";
import { DataTable } from "../DataTable/DataTable";
import { NameCell } from "../DataTable/NameCell";
import type { Column, TableState } from "../DataTable/types";
import { Money } from "../Money/Money";
import { EmptyState, ErrorState } from "../States/States";
import { StatusWord } from "../StatusWord/StatusWord";
import { BILLS, type DemoBill } from "./demo";

const COLUMNS: readonly Column<DemoBill>[] = [
  { key: "supplier", label: "Supplier", icon: "type", width: "minmax(0,2fr)", render: (b) => <NameCell initials={b.initials} name={b.supplier} sub={b.number} /> },
  { key: "amount", label: "Amount", icon: "hash", align: "end", width: "120px", render: (b) => <Money value={b.amount} /> },
  { key: "reading", label: "Reading", icon: "circd", width: "minmax(0,1.2fr)", render: (b) => <StatusWord tone={b.tone}>{b.reading}</StatusWord> },
];

const RETRY_MS = 900;

/** The states every data surface owes: loading in the shape of its rows, an error with Retry, empty. */
export function StatesSection() {
  const [syncState, setSyncState] = useState<"error" | "retrying" | "ready">("error");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const retry = () => {
    setSyncState("retrying");
    timer.current = window.setTimeout(() => setSyncState("ready"), RETRY_MS);
  };
  const failed: TableState<DemoBill> =
    syncState === "ready"
      ? { status: "ready", rows: BILLS.slice(0, 3) }
      : { status: "error", title: "The bills did not load", text: "tramp could not reach the server. Your work is safe.", onRetry: retry, retrying: syncState === "retrying" };

  return (
    <div className="tk-g-page tk-g-grid2">
      <DataTable label="Bills while they load" idBase="g-load" columns={COLUMNS} rowKey={(b) => b.id} rowName={(b) => b.supplier}
        head={<CardHead title="Loading" aside="The rows' shape, never a word" />} state={{ status: "loading" }} empty={{ title: "No bill" }} />
      <DataTable label="Bills after an error" idBase="g-error" columns={COLUMNS} rowKey={(b) => b.id} rowName={(b) => b.supplier}
        head={<CardHead title="Error with Retry" aside={syncState === "ready" ? "Loaded after the retry" : "Retry runs the read again"} />} state={failed} empty={{ title: "No bill" }}
        footer={{ start: "3 bills" }} />
      <Card as="section" aria-label="Empty state" fill>
        <CardHead title="Empty" aside="A place with nothing in it yet" />
        <EmptyState
          title="No app yet"
          text="An app lets your own program read tramp: payments, bills and documents, for the companies you choose. It never approves and never pays."
          action={<Button variant="primary">Create app</Button>}
        />
      </Card>
      <Card as="section" aria-label="Error on a page" padded>
        <ErrorState title="Odoo refused this item" text="Account 612000 is archived in Odoo. Pick an account that is in use, then retry." />
      </Card>
    </div>
  );
}
