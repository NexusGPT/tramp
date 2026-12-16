import type { Session } from "../context.js";

/**
 * Seam 2 of version 2: scope. A part registers how to find the entity of its record ids; the core asks it before the
 * handler. A path id of a version 2 record with no resolver answers 404 (fail closed).
 *
 * Keyed on the path name AND the id prefix (docs/CORE-SEAMS-V2.md, asked by svc-reports and svc-developer): one
 * path name ({appId}, {exportId}, {shareId}, {taskId}, {domainId}) is used by several areas, each for its own record,
 * so each registers the prefixes of its records. A registration without prefixes answers every id of its name (the
 * form of f972fb6) and stays allowed; a prefixed one wins for its prefixes.
 */
export type ScopeResolver = (input: { id: string; session: Session; db: unknown }) => Promise<boolean>;

interface NameSlots {
  any: ScopeResolver | undefined;
  byPrefix: Map<string, ScopeResolver>;
}
const slots = new Map<string, NameSlots>();

function slotsOf(param: string): NameSlots {
  let s = slots.get(param);
  if (s === undefined) {
    s = { any: undefined, byPrefix: new Map() };
    slots.set(param, s);
  }
  return s;
}

/** The prefix of a record id: the letters before its first underscore ("dap" of "dap_0123…"). */
export function idPrefixOf(id: string): string {
  const i = id.indexOf("_");
  return i <= 0 ? "" : id.slice(0, i);
}

/**
 * Registers the resolver of a path parameter name (e.g. "expenseId"), for the given id prefixes or, without
 * prefixes, for every id of that name. A second registration of one (name, prefix) or of one name without prefixes
 * is refused.
 */
export function registerScopeResolver(param: string, resolver: ScopeResolver, opts: { prefixes?: readonly string[] } = {}): () => void {
  const s = slotsOf(param);
  const prefixes = opts.prefixes ?? [];
  if (prefixes.length === 0) {
    if (s.any !== undefined) throw new Error(`a scope resolver for {${param}} is already registered`);
    s.any = resolver;
    return () => {
      if (s.any === resolver) s.any = undefined;
    };
  }
  for (const p of prefixes) if (s.byPrefix.has(p)) throw new Error(`a scope resolver for {${param}} with prefix ${p}_ is already registered`);
  for (const p of prefixes) s.byPrefix.set(p, resolver);
  return () => {
    for (const p of prefixes) if (s.byPrefix.get(p) === resolver) s.byPrefix.delete(p);
  };
}

/** The resolver for this path name and, when given, this id: the id's prefix first, then the name's catch-all. */
export function scopeResolverOf(param: string, id?: string): ScopeResolver | undefined {
  const s = slots.get(param);
  if (s === undefined) return undefined;
  if (id !== undefined) {
    const byPrefix = s.byPrefix.get(idPrefixOf(id));
    if (byPrefix !== undefined) return byPrefix;
  }
  return s.any;
}
