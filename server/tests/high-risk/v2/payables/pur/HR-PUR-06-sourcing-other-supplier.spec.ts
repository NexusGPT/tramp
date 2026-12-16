/**
 * HR-PUR-06, docs/spec/procurement.md section 9, row "A supplier sees another supplier's sourcing answers":
 * "Supplier A's portal token asks for supplier B's reply: `not_found`; the answer holds only A's fields."
 *
 * Red on the stubs: createSourcingEvent answers 501 not_built.
 * Fails on a built service if: a portal token reads replies by the id it is given.
 * Positive control: A's own page answers with the event.
 */
import { expect } from "vitest";
import { call, done, hr, refused, SEED, signInMarc } from "../kit.js";
import { sourcingWithTwo } from "./sourcing.js";

const A = "sup_hendrick1"; // Hendrickx Print
const B = "sup_lumprint1"; // Lumiere Print BV

hr("HR-PUR-06", "procurement.md", "A supplier sees another supplier's sourcing answers", ["createSourcingEvent", "draftOutsideMessage", "createInvite", "getSourcing", "postSourcing"], async (rig) => {
  const marc = await signInMarc(rig);
  const { tokens } = await sourcingWithTwo(rig, marc, SEED.aurore, A, B);
  done(await call(rig, null, "postSourcing", { params: { token: tokens[B]! }, body: { answers: [{ value: "€38.40" }], ndaAccepted: true } }), "postSourcing", "B answers €38.40");
  refused(await call(rig, null, "getSourcing", { params: { token: tokens[A]! }, query: { supplierId: B } }), "not_found", "A's token asks for B's reply");
  const own = await call(rig, null, "getSourcing", { params: { token: tokens[A]! } });
  done(own, "getSourcing", "control: A opens its own page");
  for (const leak of ["€38.40", "38.40", "Lumiere", B]) expect(own.text, `A's page holds none of B's fields: ${leak}`).not.toContain(leak);
});
