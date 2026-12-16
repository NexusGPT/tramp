import { z } from "zod";

/** The AI access levels of a role (DEV-33; developer-platform.md 5.12): a view over two actions of `role.actions`. */
export const AI_ACTIONS = ["connect_ai_tool", "manage_ai_tools"] as const;
export type AiAccess = "none" | "own" | "all";

export function accessOf(actions: readonly string[]): AiAccess {
  if (actions.includes("manage_ai_tools") && actions.includes("connect_ai_tool")) return "all";
  return actions.includes("connect_ai_tool") ? "own" : "none";
}

/** The role's actions with the two AI actions set for `level`; every other action kept as it was. */
export function withAccess(actions: readonly string[], level: AiAccess): string[] {
  const rest = actions.filter((a) => !(AI_ACTIONS as readonly string[]).includes(a));
  return level === "none" ? rest : level === "own" ? [...rest, "connect_ai_tool"] : [...rest, ...AI_ACTIONS];
}

export const SetAiAccessBody = z.object({ roles: z.array(z.object({ roleId: z.string().regex(/^rol_[0-9a-z]{6,40}$/), access: z.enum(["none", "own", "all"]) }).strict()).min(1).max(200) }).strict();
