import type { SeedRecords } from "../../kit.js";
import { emptyRecords, mergeInto } from "../../kit.js";
import type { V2Records } from "../../v2/kit.js";

/** One journey's start: rows for version 1's stores, version 2 records, and updates that set a fixed value. */
export interface StepPart {
  v1: SeedRecords;
  v2: V2Records;
  updates: { sql: string; params: unknown[] }[];
}

export const part = (v1: Partial<SeedRecords>, v2: V2Records = {}, updates: StepPart["updates"] = []): StepPart => ({ v1: mergeInto(emptyRecords(), v1), v2, updates });
