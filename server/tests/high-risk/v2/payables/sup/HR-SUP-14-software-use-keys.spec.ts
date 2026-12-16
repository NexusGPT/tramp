/**
 * HR-SUP-14, docs/spec/vendors.md section 9, row "Software use leaks people's sign-in data":
 * "A member calling `softwareUse` answers `not_allowed`; the sign-in system key never appears in any answer or log."
 *
 * Red on the stubs: softwareUse answers 501 not_built.
 * Fails on a built service if: a member reads software use, or an answer or event_log line carries a key field.
 * Positive control: Marc's call answers (200, or upstream_down with no sign-in system linked).
 */
import { expect } from "vitest";
import { call, count, hr, objects, refused, refusedOneOf, signInCamille, signInMarc } from "../kit.js";

const KEY_FIELD = /(api|admin|access|secret|private)_?key|secret|token/i;

hr("HR-SUP-14", "vendors.md", "Software use leaks people's sign-in data", ["softwareUse"], async (rig) => {
  const camille = await signInCamille(rig);
  const marc = await signInMarc(rig);
  refused(await call(rig, camille, "softwareUse", { query: { days: 30 } }), "not_allowed", "Camille (member) calls softwareUse");
  const lead = await call(rig, marc, "softwareUse", { query: { days: 30 } });
  if (lead.status !== 200) refusedOneOf(lead, ["upstream_down"], "control: Marc's call");
  expect(objects(lead.body, (o) => Object.keys(o).some((k) => KEY_FIELD.test(k))).length, "no key field in the answer").toBe(0);
  expect(count(rig, "SELECT count(*) FROM event_log WHERE detail::text ~* '(api|admin|access|private)_?key|secret'"), "no key in the event log").toBe(0);
});
