import { Card, CardHead, Icon, KeyValue } from "../../components";
import { fullDay, type Movement } from "./wording";

/**
 * "Where tramp looked". The payment's own bank text is served (GetMovementResponse.reference). The drawing's two
 * other rows (the mailbox searches, the documents added), the time of the last look and the bank row's result
 * ("No invoice number found") are not in the contract yet: they are left out, never invented (handoff: "Gaps").
 */
export function LookedCard({ m }: { m: Movement }) {
  return (
    <Card className="pm-look" aria-labelledby="pm-look-title">
      <CardHead id="pm-look-title" title="Where tramp looked" />
      <div className="pm-look-row">
        <Icon name="bank" />
        <span className="pm-look-text">
          <b>Bank text</b>
          <small>{m.reference ?? "No text with this payment"}</small>
        </span>
      </div>
    </Card>
  );
}

/** The payment's facts: the day, the account and the company. */
export function DetailsCard({ m }: { m: Movement }) {
  return (
    <Card className="pm-details" aria-labelledby="pm-details-title">
      <CardHead id="pm-details-title" title="Details" />
      <KeyValue
        space="inset"
        rows={[
          { label: m.direction === "in" ? "Received" : "Paid", value: fullDay(m.date) },
          { label: "Account", value: m.account.label },
          { label: "Company", value: m.entity.name },
        ]}
      />
    </Card>
  );
}
