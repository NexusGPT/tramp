import { z } from "zod";

/** The paths of a served interface description, and the comparison of served vs described routes (CT-001, CT-012, CT-013). */
const Operation = z.looseObject({ tags: z.array(z.string()).optional(), security: z.array(z.unknown()).optional() });
export const OpenApiDoc = z.looseObject({ paths: z.record(z.string(), z.record(z.string(), Operation)) });
export type OpenApiDoc = z.infer<typeof OpenApiDoc>;

export function describedKeys(doc: OpenApiDoc): string[] {
  const keys: string[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of Object.keys(item)) keys.push(`${method.toUpperCase()} ${path}`);
  }
  return keys.sort();
}

/** What is served and not described, and what is described and not served. */
export function routeDrift(served: readonly string[], described: readonly string[]) {
  const d = new Set(described);
  const s = new Set(served);
  return {
    servedNotDescribed: served.filter((k) => !d.has(k)),
    describedNotServed: described.filter((k) => !s.has(k)),
  };
}
