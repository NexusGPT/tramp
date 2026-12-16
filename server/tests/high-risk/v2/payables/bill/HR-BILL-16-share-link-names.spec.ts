/**
 * HR-BILL-16, docs/spec/bill-pay.md section 9, row "A client's name leaks into a share link":
 * "The share page of Delvaux's profile shows no payer name of another organisation." Section 6: shareProfile
 * (what, endsOn) gives a link; openShare `GET /share/{token}` shows the shared profile.
 *
 * Red on the stubs: the portal sign-in (createCode) answers 501 not_built.
 * Fails on a built service if: the shared profile carries the name of any organisation or entity that pays Delvaux.
 * Positive control: the page shows Delvaux's own name.
 */
import { expect } from "vitest";
import { call, done, hr, objects, portalSignIn } from "../kit.js";

hr("HR-BILL-16", "bill-pay.md", "A client's name leaks into a share link", ["createCode", "createSession", "shareProfile", "openShare"], async (rig) => {
  const portal = await portalSignIn(rig, "facturatie@delvaux-transport.example");
  const shared = await call(rig, null, "shareProfile", { token: portal, body: { what: ["details", "bank_account"], endsOn: "2026-12-31" } });
  done(shared, "shareProfile", "Delvaux shares its profile");
  const link = String(objects(shared.body, (o) => typeof o.url === "string" || typeof o.link === "string").map((o) => o.url ?? o.link)[0] ?? "");
  const token = link.split("/share/")[1]?.split(/[?#]/)[0];
  expect(token, `the share answer gives a /share/{token} link: ${shared.text.slice(0, 200)}`).toBeTruthy();
  const page = await call(rig, null, "openShare", { params: { token: token! } });
  done(page, "openShare", "a stranger opens the share link");
  expect(page.text, "control: the page shows Delvaux").toContain("Delvaux");
  const payers = [...rig.sql("SELECT name FROM organisation"), ...rig.sql("SELECT name FROM entity")].map((r) => r[0]!);
  expect(payers.length, "control: the seed holds the paying organisations and entities").toBeGreaterThan(3);
  for (const name of payers) expect(page.text, `the share page names no payer: ${name}`).not.toContain(name);
});
