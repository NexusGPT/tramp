import { useState } from "react";
import { Avatar } from "../Avatar/Avatar";
import { Button, IconButton } from "../Button/Button";
import { Card } from "../Card/Card";
import { Field } from "../Field/Field";
import { KeyValue } from "../KeyValue/KeyValue";
import { Money } from "../Money/Money";
import { PageHead } from "../PageHead/PageHead";
import { StatusWord } from "../StatusWord/StatusWord";
import { TabPanel, Tabs } from "../Tabs/Tabs";
import { eur } from "./demo";

type SupplierTab = "overview" | "bills" | "accounts" | "documents" | "history";

const TAB_TEXT: Record<SupplierTab, string> = {
  overview: "Supplier of Aurore and Lumen since 2019. Pays in 30 days.",
  bills: "13 bills, the last one DT-2026-121 of 412.00 euros.",
  accounts: "2 bank accounts: BE62 5100 0754 7061 and the new BE34 0019 9471 8821.",
  documents: "13 documents, each matched to its bill.",
  history: "Every change of this supplier, newest first.",
};

/** The small parts: status words, amounts, buttons, initials, a field, facts and the page tabs. */
export function WordsSection({ onOpenApp }: { onOpenApp: () => void }) {
  const [tab, setTab] = useState<SupplierTab>("accounts");
  return (
    <div className="tk-g-page">
      <PageHead
        path={[{ label: "Spend", href: "#" }, { label: "Suppliers", href: "#" }]}
        initials="DT"
        title="Delvaux Transport & Logistique BVBA"
        meta={["Supplier of Aurore and Lumen", "Owner: you", "Pays in 30 days"]}
        actions={<Button variant="ghost">Edit</Button>}
      />
      <Tabs
        label="Supplier sections"
        idBase="g-sup"
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: "Overview" },
          { id: "bills", label: "Bills", count: 13 },
          { id: "accounts", label: "Bank accounts", count: 2 },
          { id: "documents", label: "Documents", count: 13 },
          { id: "history", label: "History" },
        ]}
      />
      <TabPanel idBase="g-sup" id={tab} className="tk-g-tabtext">{TAB_TEXT[tab]}</TabPanel>
      <div className="tk-g-grid3">
        <Card padded aria-label="Status words">
          <p className="tk-g-label">Status words</p>
          <ul className="tk-g-list">
            <li><StatusWord tone="late">Late by 3 days</StatusWord></li>
            <li><StatusWord tone="wait">Coding to accept</StatusWord></li>
            <li><StatusWord tone="ok">Ready to submit</StatusWord></li>
            <li><StatusWord tone="neutral">Draft</StatusWord></li>
            <li><StatusWord tone="muted">Paid</StatusWord></li>
          </ul>
        </Card>
        <Card padded aria-label="Amounts">
          <p className="tk-g-label">Amounts</p>
          <div className="tk-g-stack">
            <Money value={eur(509456)} size="xl" />
            <Money value={eur(163346)} size="l" split={false} />
            <span>Row amount <Money value={eur(41200)} /></span>
            <span>Over the plan <Money value={{ cents: 11346, currency: "EUR", sign: "negative" }} tone="late" /></span>
            <span>Yen, no minor units <Money value={{ cents: 48000, currency: "JPY" }} /></span>
          </div>
        </Card>
        <Card padded aria-label="Facts">
          <p className="tk-g-label">Facts</p>
          <KeyValue rows={[{ label: "Bill date", value: "12 Nov 2026" }, { label: "Lines", value: "2 · 6130 Transport" }, { label: "After this bill", value: "106% of November", tone: "late" }]} />
        </Card>
        <Card padded aria-label="Buttons">
          <p className="tk-g-label">Buttons</p>
          <div className="tk-g-wrap">
            <Button variant="primary" onClick={onOpenApp}>Create app</Button>
            <Button>Bills address</Button>
            <Button variant="ghost">Edit</Button>
            <Button variant="reject">Reject</Button>
            <Button variant="link">Close</Button>
            <Button size="s" icon="plus">Add line</Button>
            <IconButton icon="cols" label="Columns" />
            <IconButton icon="bell" label="Notifications" variant="raised" dot />
          </div>
        </Card>
        <Card padded aria-label="Initials">
          <p className="tk-g-label">Initials, one grey</p>
          <div className="tk-g-wrap">
            <Avatar initials="CL" label="Camille Lefèvre" />
            <Avatar initials="MD" label="Marc Dumont" />
            <Avatar initials="DT" size="l" label="Delvaux Transport" />
          </div>
        </Card>
        <Card padded aria-label="Field">
          <Field label="Reaches" defaultValue="The whole organisation" hint="Change it per app" />
        </Card>
      </div>
    </div>
  );
}
