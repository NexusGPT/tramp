import type { BillMailAddress, BillMailMessage } from "../../../src/areas/bills-intake/intake/types.js";
import { createIntakeMailSink, setIntakeMailSource } from "../../../src/areas/intake/mail-source.js";
import { readIntakeMail } from "../../../src/areas/intake/usecases/read-intake-mail.js";
import type { Bench } from "./bench.js";

/** Mail for the bills purpose, read by svc-intake's mailbox job from a test sink (no real mailbox). */
const sink = createIntakeMailSink();
setIntakeMailSource(sink);

export const ORG = "org_demogroup";
export const AURORE = "ent_aurore01";
export const COBALT = "ent_cobalt01";
export const DELVAUX = "sup_delvaux01";
export const AURORE_ADDRESS: BillMailAddress = { id: "ina_aurbills1", organisationId: ORG, entityId: AURORE, purpose: "bills", address: "factures-aurore@centres-example.test", createdBy: "per_marc0001" };
export const SHARED_ADDRESS: BillMailAddress = { id: "ina_sharedbills1", organisationId: ORG, entityId: null, purpose: "bills", address: "factures@centres-example.test", createdBy: "per_marc0001" };

let n = 0;
export function mail(attachments: BillMailMessage["attachments"], over: Partial<BillMailMessage> = {}): BillMailMessage {
  n += 1;
  return {
    messageId: `<bills-test-${n}@mail.delvaux-transport.example>`, from: "Delvaux Facturatie <facturatie@delvaux-transport.example>", to: [AURORE_ADDRESS.address], cc: [],
    subject: "Factuur", receivedAt: "2026-11-17T08:00:00+01:00", inReplyTo: null, labels: [], authenticationResults: "mx.example; spf=pass; dkim=pass; dmarc=pass",
    attachments, ...over,
  };
}
export const pdf = (fileName: string, bytes: Uint8Array) => ({ fileName, contentType: "application/pdf", bytes });

/** The two intake addresses of purpose bills (one of Aurore, one shared), an AI key that works, Delvaux's terms. */
export async function setUp(bench: Bench): Promise<void> {
  const org = (await bench.rows(`SELECT organisation_id FROM entity WHERE id = $1`, [AURORE]))[0]?.organisation_id;
  if (org !== ORG) throw new Error(`the seed's organisation is ${String(org)}, not ${ORG}`);
  // The demo seed holds Aurore's bills address (ina_aurbills1) and an AI setting with no key; the shared address is the test's.
  for (const a of [AURORE_ADDRESS, SHARED_ADDRESS]) {
    await bench.rows(
      `INSERT INTO intake_address (id, organisation_id, entity_id, purpose, address, connection_id, route, state, created_by)
       SELECT $1, $2, $3, 'bills', $4, 'con_auroremail', 'alias', 'receiving', $5 WHERE NOT EXISTS (SELECT 1 FROM intake_address WHERE id = $1)`,
      [a.id, a.organisationId, a.entityId, a.address, a.createdBy],
    );
  }
  await bench.rows(`INSERT INTO ai_setting (id, organisation_id, route, key_state) SELECT 'aset_billstest1', $1, 'own_key', 'works' WHERE NOT EXISTS (SELECT 1 FROM ai_setting WHERE organisation_id = $1)`, [ORG]);
  await bench.rows(`UPDATE ai_setting SET key_state = 'works' WHERE organisation_id = $1`, [ORG]);
  await bench.rows(`UPDATE supplier SET payment_terms_days = 30, default_entity_id = $2 WHERE id = $1`, [DELVAUX, AURORE]);
}

/** What the mailbox job logged for one email (the product's intake_mail line). */
export interface Delivered {
  outcome: string;
  reason: string | null;
  billIds: string[];
  madeIds: string[];
  intakeMailId: string;
}

/**
 * One email through the REAL mailbox job (svc-intake's readIntakeMail): the mail sits in the test sink of the mailbox the
 * address's connection reads; the job finds it, logs it and hands it to the handler registered for `bills` (this part's,
 * registered when buildApp loaded the route file). Everything asserted afterwards was written by the product.
 */
export async function deliver(bench: Bench, message: BillMailMessage, address: BillMailAddress = AURORE_ADDRESS): Promise<Delivered> {
  const mailbox = (await bench.rows(`SELECT e.mailbox FROM intake_address a JOIN connection c ON c.id = a.connection_id JOIN entity e ON e.id = c.entity_id WHERE a.id = $1`, [address.id]))[0]?.mailbox;
  if (typeof mailbox !== "string") throw new Error(`address ${address.id} reads no mailbox`);
  sink.deliver(mailbox, { ...message, attachments: [...message.attachments] });
  await readIntakeMail({ db: bench.db, ports: bench.ports, log: () => undefined }, { today: "2026-11-17", now: "2026-11-17T09:00:00+01:00" });
  const line = (await bench.rows(`SELECT id, outcome, reason, bill_ids, made_ids FROM intake_mail WHERE message_id = $1 AND intake_address_id = $2`, [message.messageId, address.id]))[0];
  if (line === undefined) throw new Error(`the mailbox job logged nothing for ${message.messageId}`);
  return { outcome: String(line.outcome), reason: (line.reason as string | null) ?? null, billIds: line.bill_ids as string[], madeIds: line.made_ids as string[], intakeMailId: String(line.id) };
}
