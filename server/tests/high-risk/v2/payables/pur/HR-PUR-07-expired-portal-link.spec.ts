/**
 * HR-PUR-07, docs/spec/procurement.md section 9, row "A used or expired portal link opens data":
 * "A token past `SOURCING_LINK_DAYS` returns `not_found` and no event name." SOURCING_LINK_DAYS = 30 (section 7).
 *
 * Red on the stubs: createSourcingEvent answers 501 not_built.
 * Fails on a built service if: an expired token opens the page or names the event.
 * Positive control: the same token opens the event on its first day.
 */
import { expect } from "vitest";
import { call, done, hr, movableClock, refused, SEED, signInMarc } from "../kit.js";
import { EVENT_NAME, sourcingWithTwo } from "./sourcing.js";

const time = movableClock();

hr("HR-PUR-07", "procurement.md", "A used or expired portal link opens data", ["createSourcingEvent", "draftOutsideMessage", "createInvite", "getSourcing"], async (rig) => {
  const marc = await signInMarc(rig);
  const { tokens } = await sourcingWithTwo(rig, marc, SEED.aurore, "sup_hendrick1", "sup_lumprint1");
  const token = tokens["sup_hendrick1"]!;
  const first = await call(rig, null, "getSourcing", { params: { token } });
  done(first, "getSourcing", "control: the link opens on its first day");
  expect(first.text, "control: it names the event").toContain(EVENT_NAME);
  time.set("2026-12-18"); // 31 days later
  const late = await call(rig, null, "getSourcing", { params: { token } });
  refused(late, "not_found", "the link 31 days later");
  expect(late.text, "no event name").not.toContain(EVENT_NAME);
}, { clock: time.clock });
