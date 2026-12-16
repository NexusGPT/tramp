import { useState } from "react";
import { Button } from "../Button/Button";
import { Field } from "../Field/Field";
import { KeyValue } from "../KeyValue/KeyValue";
import { Money } from "../Money/Money";
import { Dialog } from "../Overlay/Dialog";
import { Drawer } from "../Overlay/Drawer";
import { StatusWord } from "../StatusWord/StatusWord";
import type { DemoBill } from "./demo";

export type GalleryOverlay = { kind: "bill"; bill: DemoBill } | { kind: "view" } | { kind: "app" } | null;

/** The dialog and the two drawers of the gallery: the bill drawer (apr-w2), the view editor and the
 *  Create app dialog (dev-4-1). One is open at a time. */
export function GalleryOverlays({ open, onClose }: { open: GalleryOverlay; onClose: () => void }) {
  const [name, setName] = useState("Aurore month report");
  const bill = open?.kind === "bill" ? open.bill : undefined;
  return (
    <>
      <Drawer
        open={Boolean(bill)}
        onClose={onClose}
        width="m"
        initials={bill?.initials}
        title={bill?.supplier ?? ""}
        subtitle={bill ? `Bill ${bill.number} · Aurore · Due ${bill.due}` : undefined}
        footer={<><Button variant="link" onClick={onClose}>Close</Button><span className="tk-g-gap" /><Button variant="reject" onClick={onClose}>Reject</Button><Button variant="primary" onClick={onClose}>Approve</Button></>}
      >
        {bill && (
          <>
            <div>
              <p className="tk-g-label">To approve</p>
              <Money value={bill.amount} size="l" />
            </div>
            <KeyValue rows={[{ label: "Came in", value: bill.cameIn }, { label: "Reading", value: <StatusWord tone={bill.tone}>{bill.reading}</StatusWord> }, { label: "Due", value: bill.due }]} />
          </>
        )}
      </Drawer>
      <Drawer
        open={open?.kind === "view"}
        onClose={onClose}
        title="Edit view"
        subtitle="Drafts · 5 bills"
        footer={<><span className="tk-g-gap" /><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={onClose}>Save view</Button></>}
      >
        <Field label="View name" defaultValue="Drafts" />
        <KeyValue rows={[{ label: "Shows", value: "Bills not yet submitted" }, { label: "Columns", value: "Supplier, Came in, Due, Amount, Reading" }, { label: "Sort", value: "Latest due first" }]} />
      </Drawer>
      <Dialog
        open={open?.kind === "app"}
        onClose={onClose}
        title="Create app"
        description="This is your own app, so no second admin has to approve it."
        actions={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={onClose} disabled={!name.trim()}>Create</Button></>}
      >
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} error={name.trim() ? undefined : "An app needs a name"} />
        <Field label="Allowed to" mono defaultValue="movements:read bills:read" hint="Scopes, separated by a space" />
      </Dialog>
    </>
  );
}
