import { describe, expect, it } from "vitest";
import { MovementsApi, applyMatchingRun, uncertainMovements, type Pair, type ProposedCandidate } from "../src/index.js";

/** A matching run against a person's decisions, and several candidates counted once (deltas 2, 3). CT-060 to CT-066. */
type P = Pick<Pair, "id" | "movementId" | "documentId" | "state" | "candidateGroup">;
const pair = (id: string, movementId: string, documentId: string, state: P["state"], candidateGroup: string | null = null): P => ({
  id,
  movementId,
  documentId,
  state,
  candidateGroup,
});
const proposal = (movementId: string, documentIds: string[], state: ProposedCandidate["state"] = "sure"): ProposedCandidate => ({
  movementId,
  documentIds,
  state,
  rule: "same amount and supplier",
});

describe("a matching run never overrides a person's decision (delta 3)", () => {
  it("CT-060 a confirmed pair stays, and its movement gets no new proposal", () => {
    const existing = [pair("pair_conf0001", "mv_gn20261017", "doc_gnphoto01", "confirmed")];
    const plan = applyMatchingRun(existing, [proposal("mv_gn20261017", ["doc_other001"]), proposal("mv_gn20261017", ["doc_gnphoto01"])]);
    expect(plan).toEqual({ keep: ["pair_conf0001"], remove: [], add: [] });
  });

  it("CT-061 a rejected (movement, document) is never proposed again; a group holding it is dropped whole", () => {
    const existing = [pair("pair_rej00001", "mv_ca20261029", "doc_caphoto01", "rejected")];
    const plan = applyMatchingRun(existing, [
      proposal("mv_ca20261029", ["doc_caphoto01"], "uncertain"),
      proposal("mv_ca20261029", ["doc_caphoto01", "doc_capart002"], "uncertain"),
      proposal("mv_ca20261029", ["doc_capdf0003"], "uncertain"),
    ]);
    expect(plan.keep).toEqual(["pair_rej00001"]);
    expect(plan.add).toEqual([proposal("mv_ca20261029", ["doc_capdf0003"], "uncertain")]);
  });

  it("CT-062 a movement closed by a reason a person approved gets no proposal", () => {
    const plan = applyMatchingRun([], [proposal("mv_fee000001", ["doc_x0000001"])], new Set(["mv_fee000001"]));
    expect(plan.add).toEqual([]);
  });

  it("CT-063 tramp's own pairs: re-proposed ones keep their id, dropped ones are removed, groups compare as sets", () => {
    const existing = [
      pair("pair_sure0001", "mv_lp20261101", "doc_lp000001", "sure"),
      pair("pair_old00001", "mv_hp20261103", "doc_hp000001", "uncertain"),
      pair("pair_grp00001", "mv_gr20261104", "doc_gr000002", "uncertain", "grp_abc12345"),
      pair("pair_grp00002", "mv_gr20261104", "doc_gr000001", "uncertain", "grp_abc12345"),
    ];
    const plan = applyMatchingRun(existing, [
      proposal("mv_lp20261101", ["doc_lp000001"]),
      proposal("mv_gr20261104", ["doc_gr000001", "doc_gr000002"], "uncertain"),
      proposal("mv_hp20261103", ["doc_hp000009"], "uncertain"),
    ]);
    expect(plan.keep.sort()).toEqual(["pair_grp00001", "pair_grp00002", "pair_sure0001"]);
    expect(plan.remove).toEqual(["pair_old00001"]);
    expect(plan.add).toEqual([proposal("mv_hp20261103", ["doc_hp000009"], "uncertain")]);
  });

  it("CT-064 every existing pair lands in exactly one of keep or remove (nothing lost, nothing twice)", () => {
    const existing = [
      pair("pair_a0000001", "mv_a00000001", "doc_a0000001", "confirmed"),
      pair("pair_b0000001", "mv_b00000001", "doc_b0000001", "rejected"),
      pair("pair_c0000001", "mv_c00000001", "doc_c0000001", "sure"),
      pair("pair_d0000001", "mv_d00000001", "doc_d0000001", "uncertain"),
    ];
    const plan = applyMatchingRun(existing, [proposal("mv_c00000001", ["doc_c0000001"])]);
    const seen = [...plan.keep, ...plan.remove].sort();
    expect(seen).toEqual(existing.map((p) => p.id).sort());
  });
});

describe("one movement, counted once in Waiting, however many candidates (delta 2)", () => {
  it("CT-065 three candidates (one a group of two) for one movement: ONE row, candidateCount 3", () => {
    const rows = uncertainMovements([
      pair("pair_c1000001", "mv_ca20261029", "doc_cand0001", "uncertain"),
      pair("pair_c2000001", "mv_ca20261029", "doc_cand0002", "uncertain"),
      pair("pair_c3000001", "mv_ca20261029", "doc_cand0003", "uncertain", "grp_cabgrp01"),
      pair("pair_c3000002", "mv_ca20261029", "doc_cand0004", "uncertain", "grp_cabgrp01"),
      pair("pair_sure0001", "mv_lp20261101", "doc_lp000001", "sure"),
    ]);
    expect(rows).toEqual([{ movementId: "mv_ca20261029", pairId: "pair_c1000001", candidateCount: 3 }]);
  });

  it("CT-066 the Payment answer lists every candidate; a group holds one pair per document", () => {
    const doc = (id: string) => ({
      id,
      source: "mailbox",
      file: { url: "https://tramp.example/files/x", expiresAt: "2026-11-17T10:12:00+01:00", fileName: "a.pdf", contentType: "application/pdf" },
      supplier: "Cabinet Alpha",
      invoiceNumber: null,
      total: null,
      date: null,
      reference: null,
      addedBy: null,
    });
    const candidates = MovementsApi.MovementDetail.shape.candidates;
    expect(candidates.safeParse([{ pairIds: ["pair_c3000001", "pair_c3000002"], rule: "two documents make the amount", documents: [doc("doc_cand0003"), doc("doc_cand0004")] }]).success).toBe(true);
    expect(candidates.safeParse([{ pairIds: ["pair_c3000001"], rule: "r", documents: [doc("doc_cand0003"), doc("doc_cand0004")] }]).success).toBe(false);
  });
});
