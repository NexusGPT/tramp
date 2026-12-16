// check-lib: reads the drawn web look (mockups/journeys/phone-web.js) and the Swift token files of this
// folder, and parses both into plain values for tokens-check.mjs. No packages.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const tokensDir = path.join(repo, 'ios/Tramp/DesignSystem/Tokens');
const readToken = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''); // a missing file fails its checks

export const fail = (msg) => { console.error('PARSE: ' + msg); process.exit(2); };
export const num = (s) => Number(String(s).replace(/^\./, '0.'));
export const drawing = fs.readFileSync(path.join(repo, 'mockups/journeys/phone-web.js'), 'utf8');
export const swift = {
  tokens: readToken(path.join(tokensDir, 'TrampTokens.swift')),
  shadow: readToken(path.join(tokensDir, 'TrampShadow.swift')),
  metrics: readToken(path.join(tokensDir, 'TrampMetrics.swift')),
  font: readToken(path.join(tokensDir, 'TrampFont.swift')),
};

// ---------- the drawing ----------
export function parseHsl(body) { // "220 17% 94%" or "220 40% 20% / .08"
  const m = body.trim().match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+))?$/);
  return m && { h: num(m[1]), s: num(m[2]), l: num(m[3]), a: m[4] === undefined ? 1 : num(m[4]) };
}
function block(selector) {
  const i = drawing.indexOf(selector + '{');
  if (i < 0) fail('no block ' + selector);
  return drawing.slice(i + selector.length + 1, drawing.indexOf('}', i));
}
function colourVars(text) { // a variable whose whole value is one hsl() (shadows and gradients never match)
  const out = {};
  for (const m of text.matchAll(/--([a-z0-9]+):hsl\(([^)]*)\)\s*;?/g)) out[m[1]] = parseHsl(m[2]);
  return out;
}
export function layers(value) {
  return value.split(/,(?![^(]*\))/).map((part) => {
    const m = part.trim().match(/^(inset\s+)?(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+hsl\(([^)]*)\)$/);
    if (!m) fail('shadow layer ' + part);
    return { inset: !!m[1], x: num(m[2]), y: num(m[3]), blur: num(m[4]), c: parseHsl(m[5]) };
  });
}
export const light = block('.phone.wl.light');
export const dark = block('.phone.wl.dark');
export const drawn = { light: colourVars(light), dark: colourVars(dark) };
export function shadowVar(text, name) {
  const m = text.match(new RegExp('--' + name + ':([^;]*?)(;|$)'));
  if (!m) fail('no shadow --' + name);
  return layers(m[1]);
}
/** Every distinct hsl() literal anywhere in the drawing, as "h s l a". */
export const drawnLiterals = [...new Set([...drawing.matchAll(/hsl\(([^)]*)\)/g)]
  .map((m) => parseHsl(m[1])).filter(Boolean).map((c) => `${c.h} ${c.s} ${c.l} ${c.a}`))];

// ---------- the Swift tokens ----------
export function parseSwiftHsl(s) {
  const m = s.match(/HSL\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)/);
  return m && { h: num(m[1]), s: num(m[2]), l: num(m[3]), a: m[4] === undefined ? 1 : num(m[4]) };
}
export const table = {};
for (const m of swift.tokens.matchAll(/^\s*"([a-zA-Z0-9]+)":\s*\((HSL\([^)]*\)),\s*(HSL\([^)]*\))\),/gm)) {
  table[m[1]] = { light: parseSwiftHsl(m[2]), dark: parseSwiftHsl(m[3]) };
}
export const alias = {};
for (const m of swift.tokens.matchAll(/^\s*"([a-zA-Z0-9]+)":\s*"([a-zA-Z0-9]+)",/gm)) alias[m[1]] = m[2];
export const brand = {};
for (const m of swift.tokens.matchAll(/^\s*"([a-zA-Z0-9]+)":\s*(HSL\([^)]*\)),/gm)) brand[m[1]] = parseSwiftHsl(m[2]);
/** Every HSL literal written in the token files, as "h s l a". */
export const swiftLiterals = new Set([...(swift.tokens + swift.shadow).matchAll(/HSL\([^)]*\)/g)]
  .map((m) => parseSwiftHsl(m[0])).filter(Boolean).map((c) => `${c.h} ${c.s} ${c.l} ${c.a}`));
export function swiftLayers(src, key, theme) {
  const line = src.split('\n').find((l) => l.trim().startsWith(`"${key}":`));
  if (!line) return 'missing';
  const half = theme === 'light' ? line.split('dark:')[0] : line.split('dark:')[1];
  return [...half.matchAll(/Layer\(y:\s*(-?[\d.]+),\s*blur:\s*([\d.]+),\s*(HSL\([^)]*\))\)/g)]
    .map((m) => ({ inset: false, x: 0, y: num(m[1]), blur: num(m[2]), c: parseSwiftHsl(m[3]) }));
}
/** `static let` values of nested enums, keyed "Outer.Inner.name": CGFloat numbers and TrampFont fonts. */
export function swiftEnumValues(src) {
  const out = {}, stack = [];
  for (const line of src.split('\n')) {
    const open = line.match(/^\s*enum (\w+)/);
    if (open) stack.push(open[1]);
    const v = line.match(/static let (\w+): CGFloat = (-?[\d.]+)/);
    if (v) out[stack.join('.') + '.' + v[1]] = num(v[2]);
    const f = line.match(/static let (\w+) = TrampFont\.font\(([\d.]+), \.(\w+)/);
    if (f) out[stack.join('.') + '.' + f[1]] = { size: num(f[2]), weight: f[3] };
    const close = line.match(/^(\s*)\}\s*$/); // a bare "}" at an enum's own indent closes it
    if (close && stack.length && close[1].length <= (stack.length - 1) * 4) stack.pop();
  }
  return out;
}

// ---------- checks and the report ----------
export const results = [];
export const check = (name, want, got) => results.push({ name, ok: JSON.stringify(want) === JSON.stringify(got), want, got });
export function report() {
  const bad = results.filter((r) => !r.ok);
  const show = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v));
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `\n      drawing: ${show(r.want)}\n      tokens:  ${show(r.got)}`}`);
  console.log(`\ntokens-check: ${results.length - bad.length} of ${results.length} checks pass` + (bad.length ? `, ${bad.length} fail` : ''));
  process.exit(bad.length ? 1 : 0);
}
