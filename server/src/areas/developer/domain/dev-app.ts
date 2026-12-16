import type { V2 } from "@tramp/contracts";
import { z } from "zod";
import { APP_STATES, DEV_APP_NAME, GRANT_TYPES } from "./constants.js";
import type { AppState } from "./constants.js";
import { redirectProblem } from "./redirect.js";
import { unknownScopes } from "./scopes.js";

/** The bodies of section 6.2 (the contract leaves them open; this area freezes them here, checked at the boundary). */
export const CreateDevAppBody = z
  .object({
    name: z.string().trim().min(DEV_APP_NAME.min).max(DEV_APP_NAME.max),
    reach: z.enum(["organisation", "person"]),
    grantTypes: z.array(z.enum(GRANT_TYPES)).min(1),
    scopes: z.array(z.string()).min(1),
    redirectUris: z.array(z.string()).default([]),
    termsAccepted: z.literal(true),
  })
  .strict();
export type CreateDevAppBody = z.infer<typeof CreateDevAppBody>;

export const UpdateDevAppBody = z
  .object({ name: CreateDevAppBody.shape.name.optional(), scopes: z.array(z.string()).min(1).optional(), redirectUris: z.array(z.string()).optional() })
  .strict();
export const DecideDevAppBody = z.object({ decision: z.enum(["approve", "refuse"]) }).strict();
export const SetDevAppStateBody = z.object({ state: z.enum(["pause", "activate", "terminate"]) }).strict();

type Problem = { path: string; problem: string };

/** Every rule of Create app at once, so the person sees each wrong field (DEV-01, section 4.1). */
export function appProblems(input: { scopes: readonly string[]; redirectUris: readonly string[]; grantTypes: readonly string[] }): Problem[] {
  const problems: Problem[] = [];
  for (const s of unknownScopes(input.scopes)) problems.push({ path: "/scopes", problem: `unknown scope ${s} (developer-platform.md 7.3)` });
  input.redirectUris.forEach((uri, i) => {
    const why = redirectProblem(uri);
    if (why !== null) problems.push({ path: `/redirectUris/${i}`, problem: why });
  });
  if (input.grantTypes.includes("authorization_code") && input.redirectUris.length === 0) {
    problems.push({ path: "/redirectUris", problem: "required with the authorization code grant" });
  }
  return problems;
}

/** Which state change a decision or an action makes, or null when it is not allowed from `from`. */
export function nextState(from: AppState, action: "approve" | "refuse" | "pause" | "activate" | "terminate"): AppState | null {
  if (from === "terminated") return null;
  switch (action) {
    case "approve":
      return from === "waiting_approval" ? "active" : null;
    case "refuse":
      return from === "waiting_approval" ? "terminated" : null;
    case "pause":
      return from === "active" ? "paused" : null;
    case "activate":
      return from === "paused" ? "active" : null;
    case "terminate":
      return "terminated";
  }
}

export function isAppState(value: string | null): value is AppState {
  return value !== null && (APP_STATES as readonly string[]).includes(value);
}

/** What every answer shows of an app: never the secret hash (section 9, "A secret leaks"). */
export type DevAppView = Omit<V2.DevApp, "secretSha256">;
export function viewOf(app: V2.DevApp): DevAppView {
  const { secretSha256: _hidden, ...shown } = app;
  return shown;
}
