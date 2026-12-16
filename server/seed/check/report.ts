/** One line of the seed's own check: what was measured on the loaded database, and whether it is what was drawn. */
export interface Check {
  ok: boolean;
  name: string;
  got: string;
  want: string;
}

const show = (v: unknown): string => JSON.stringify(v);

export function expectEqual(name: string, got: unknown, want: unknown): Check {
  return { ok: show(got) === show(want), name, got: show(got), want: show(want) };
}

/** A check whose failure lists the offending values (an empty list passes). */
export function expectNone(name: string, offending: readonly unknown[]): Check {
  return { ok: offending.length === 0, name, got: show(offending.slice(0, 10)) + (offending.length > 10 ? ` (+${offending.length - 10} more)` : ""), want: "[]" };
}

export function printChecks(checks: readonly Check[]): boolean {
  for (const c of checks) {
    console.log(c.ok ? `ok   ${c.name}: ${c.got}` : `FAIL ${c.name}: got ${c.got}, want ${c.want}`);
  }
  return checks.every((c) => c.ok);
}
