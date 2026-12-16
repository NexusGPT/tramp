import { createHash } from "node:crypto";
import { describe, expect } from "vitest";
import { call, done, fileText, lit, mailCount, refused, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { row } from "./area.js";

/**
 * BILL-64 (bill-pay.md section 3): "Draws a PDF with bill, amount, date, end-to-end id, bank movement id; sending needs
 * a tap. Check: the PDF of a paid bill shows its end-to-end id." The seed's Papeterie Ouest order po_po1180000 is paid:
 * seen on the bank as movement mv_po20261113 on 13 Nov 2026.
 */
const ORDER = "po_po1180000";
const MOVEMENT = "mv_po20261113";

/** A one-use tap token as svc-notices' draftOutsideMessage stores it (only its hash; subject = the order). */
function tapRow(rig: AreaRig, personId: string, token: string): void {
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  rig.sql(
    `INSERT INTO tap_token (token_sha256, person_id, subject_type, subject_id, expires_at, created_at)
     VALUES ('${hash}', ${lit(personId)}, 'payment_order', ${lit(ORDER)}, '2099-01-01T00:00:00Z', '2026-11-17T09:00:00+01:00')`,
  );
}

describe("bills-pay: remittance advice (section 3, P1)", () => {
  row("BILL-64", "The PDF of a paid bill shows its end-to-end id", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const got = await call(rig, marc, "getRemittance", { params: { orderId: ORDER } });
    done(got, "getRemittance", "Marc downloads the remittance of the paid Papeterie Ouest bill");
    const pdf = await fileText(rig, got, "the remittance PDF");
    expect(pdf.startsWith("%PDF-"), "the link opens a PDF").toBe(true);
    expect(pdf, "the PDF shows the end-to-end id").toContain(ORDER);
    expect(pdf, "the PDF shows the bank movement id").toContain(MOVEMENT);
    expect(pdf, "the PDF shows the bill").toContain("PO-118");
    expect(pdf, "the PDF shows the amount").toContain("388.00");
  });

  row("BILL-64", "sending needs a tap: no token, another person's token or a used token sends nothing", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    const camille = await signInCamille(rig);
    const send = (tapToken?: string) => call(rig, marc, "sendRemittance", { params: { orderId: ORDER }, body: tapToken === undefined ? {} : { tapToken } });
    refused(await send(), "not_allowed", "send with no tap token");
    tapRow(rig, camille.personId, "camilles-token-0123456789");
    refused(await send("camilles-token-0123456789"), "not_allowed", "Marc sends with Camille's token");
    expect(await mailCount(rig), "no mail left").toBe(0);

    tapRow(rig, marc.personId, "marcs-token-0123456789");
    done(await send("marcs-token-0123456789"), "sendRemittance", "control: Marc's own tapped draft");
    expect(await mailCount(rig), "control: exactly one mail").toBe(1);
    refused(await send("marcs-token-0123456789"), "not_allowed", "the same token again");
    expect(await mailCount(rig), "the used token sends nothing more").toBe(1);
  });
});
