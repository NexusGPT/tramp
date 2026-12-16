/* The kit's colours equal the drawn look. Reads tokens.css and the drawings' own stylesheets
   (mockups/journeys: look-base.css, rough.css, look-ramp.css, rough-web.css, hand.css, in the bundle order
   of the drawings, a later rule winning), and compares every colour token both ways, light and dark.
   It goes red when the drawing or the kit changes one value without the other. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const here = (p: string) => new URL(p, import.meta.url);
const read = (p: string) => readFileSync(here(p), "utf8");
const DRAWN = ["look-base.css", "rough.css", "look-ramp.css", "rough-web.css", "hand.css"].map((f) =>
  read(`../../../mockups/journeys/${f}`),
);
const KIT = read("./tokens.css");

type Theme = "light" | "dark";
const norm = (v: string) => v.replace(/\s+/g, " ").replace(/\s*,\s*/g, ",").trim();

/** Every --name: value inside the rule blocks whose selector is exactly `selector`, in file order. */
function declarations(css: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = new RegExp(`(^|[}\\s])${selector.replace(/[.[\]]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`, "g");
  for (const m of css.matchAll(re)) {
    for (const d of (m[2] ?? "").matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);?/g)) out.set(d[1] ?? "", norm(d[2] ?? ""));
  }
  return out;
}

/** The value of each drawn token in one theme: .frame first, then .light or .dark, later files winning. */
function drawn(theme: Theme): Map<string, string> {
  const all = new Map<string, string>();
  for (const css of DRAWN) {
    for (const [k, v] of declarations(css, ".frame")) all.set(k, v);
    for (const [k, v] of declarations(css, `.${theme}`)) all.set(k, v);
  }
  return all;
}

/** Resolves light-dark(a, b) to a or b, keeping everything else as written. */
function pick(value: string, theme: Theme): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const at = value.indexOf("light-dark(", i);
    if (at < 0) return norm(out + value.slice(i));
    out += value.slice(i, at);
    let depth = 0;
    let j = at + "light-dark(".length;
    const start = j;
    let comma = -1;
    for (; j < value.length; j++) {
      const c = value[j];
      if (c === "(") depth++;
      else if (c === ")") {
        if (depth === 0) break;
        depth--;
      } else if (c === "," && depth === 0 && comma < 0) comma = j;
    }
    out += theme === "light" ? value.slice(start, comma) : value.slice(comma + 1, j);
    i = j + 1;
  }
  return norm(out);
}

const kitTokens = [...declarations(KIT, ":root,\n[data-theme]")];
const COLOUR_TOKENS = kitTokens.filter(([, v]) => /hsl\(|light-dark\(/.test(v));

describe("the kit's colours are the drawn look's colours", () => {
  it("reads both sides (a check that reads nothing is void)", () => {
    expect(drawn("light").size).toBeGreaterThan(40);
    expect(drawn("dark").size).toBeGreaterThan(40);
    expect(COLOUR_TOKENS.length).toBeGreaterThan(50);
  });

  for (const theme of ["light", "dark"] as const) {
    it(`every kit colour that the drawings also name is equal, ${theme}`, () => {
      const d = drawn(theme);
      const diffs: string[] = [];
      let compared = 0;
      for (const [name, value] of COLOUR_TOKENS) {
        const want = d.get(name);
        if (want === undefined) continue;
        compared++;
        if (pick(value, theme) !== want) diffs.push(`${name}: kit ${pick(value, theme)} · drawn ${want}`);
      }
      expect(diffs).toEqual([]);
      expect(compared).toBeGreaterThanOrEqual(45);
    });
  }

  it("names the few kit colours the drawings write as literals inside rules", () => {
    const d = drawn("light");
    const own = COLOUR_TOKENS.map(([n]) => n).filter((n) => !d.has(n));
    expect(own.sort()).toEqual(["--mark", "--scrim-dialog", "--scrim-drawer", "--sh-pin", "--sh-primary", "--sh-well", "--waitdot", "--waitfill", "--waitring"].sort());
  });
});
