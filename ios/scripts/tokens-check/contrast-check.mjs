#!/usr/bin/env node
// contrast-check: every text colour the web look puts on a ground, measured from the tokens themselves,
// in light and in dark, against WCAG 2 AA (4.5:1 for text under 24 pt, or under 18.7 pt bold; 3:1 above).
//
// The pairs are the ones phone-web.js draws (each line names its rule). The ratios are computed from the
// hue / saturation / lightness in TrampTokens.swift by the CSS formula, which the Swift conversion equals
// to the byte (see _captures/ios-tokens/swift-vs-chromium.txt).
//
// Run: node ios/Tramp/DesignSystem/Tokens/Check/contrast-check.mjs   (no packages)
// Exit 0: every text pair passes. Exit 1: each failing pair is listed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(here, '../../Tramp/DesignSystem/Tokens/TrampTokens.swift'), 'utf8');
const num = (s) => Number(s);
const hsl = (s) => { const m = s.match(/HSL\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)/); return m && { h: num(m[1]), s: num(m[2]), l: num(m[3]) }; };
const table = {};
for (const m of src.matchAll(/^\s*"([a-zA-Z0-9]+)":\s*\((HSL\([^)]*\)),\s*(HSL\([^)]*\))\),/gm)) table[m[1]] = { light: hsl(m[2]), dark: hsl(m[3]) };
const brand = {};
for (const m of src.matchAll(/^\s*"([a-zA-Z0-9]+)":\s*(HSL\([^)]*\)),/gm)) brand[m[1]] = hsl(m[2]);
const colour = (name, theme) => (table[name] ? table[name][theme] : brand[name]);

function rgb({ h, s, l }) {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255) / 255); // the 8-bit value the screen shows
}
const lum = (c) => { const [r, g, b] = rgb(c).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// [text token, ground token, what it is (the drawing's rule), large text?]
const pairs = [
  ['tx', 'bg', 'text on the page ground (.wl .screen)', false],
  ['tx', 'card', 'text on a card (.wl .card …{color:var(--tx)})', false],
  ['tx', 'card2', 'text in a well or second card', false],
  ['tx', 'chip', 'the open menu page (.wl .nav .on)', false],
  ['mu', 'bg', 'muted text on the page ground (.sec a)', false],
  ['mu', 'card', 'muted text on a card, menu words (.wl .nav>div)', false],
  ['mu', 'card2', 'muted text in a well', false],
  ['mu', 'chip', 'a tag and initials (.wl .tag, .wl .orb)', false],
  ['heromu', 'hero', 'muted text on a hero card', false],
  ['late', 'card', 'a late word on a card (.wl .late)', false],
  ['late', 'bg', 'a late word on the page', false],
  ['late', 'latebg', 'a late tag and a bad note (.wl .tag.r, .note2.bad)', false],
  ['wait', 'card', 'an amber word on a card', false],
  ['waittx', 'waitbg', 'a waiting tag and a warning note (.wl .tag.a, .note2.warn, .facts .w)', false],
  ['ok', 'okbg', 'a paid tag and a good note (.wl .tag.g, .after, .note2.ok)', false],
  ['ok', 'card', 'a green value in a form (.frm .fr .ok3)', false],
  ['seltx', 'sel', 'a selected tag (.wl .tag.c)', false],
  ['ink', 'cy', 'the main action label (.wl .btn.m)', false],
  ['mu', 'card', 'the hero cents, 19/500 (.wl .big .c)', false],
  ['tx', 'card', 'the hero amount, 32/600 (.wl .big)', true],
];
// Marks that are not text (WCAG 1.4.11, 3:1), reported for reading; each sits beside a word that
// carries the same meaning, so none is the only cue.
const marks = [
  ['late', 'card', 'the red dot before a late word'],
  ['waitDot', 'card', 'the amber dot before a waiting word'],
  ['ok', 'card', 'the green dot of a paid step'],
  ['cy', 'card', 'the cyan main action against its card'],
  ['li2', 'card', 'the outline of a secondary button'],
];

let fails = 0;
const lines = [];
for (const theme of ['light', 'dark']) {
  lines.push(`\n${theme.toUpperCase()}  text pairs (bar 4.5:1, large text 3:1)`);
  for (const [t, g, what, large] of pairs) {
    const tc = colour(t, theme), gc = colour(g, theme);
    if (!tc || !gc) { lines.push(`MISSING ${t} on ${g}`); fails++; continue; }
    const r = ratio(tc, gc), bar = large ? 3 : 4.5, ok = r >= bar;
    if (!ok) fails++;
    lines.push(`${ok ? 'PASS' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1  ${t} on ${g}  (${what})`);
  }
  lines.push(`${theme.toUpperCase()}  marks, not text (WCAG 1.4.11 bar 3:1; each has a word beside it)`);
  for (const [t, g, what] of marks) {
    const r = ratio(colour(t, theme), colour(g, theme));
    lines.push(`${r >= 3 ? 'meets' : 'below'}  ${r.toFixed(2).padStart(5)}:1  ${t} on ${g}  (${what})`);
  }
}
console.log(lines.join('\n'));
console.log(`\ncontrast-check: ${pairs.length * 2 - fails} of ${pairs.length * 2} text pairs pass WCAG AA` + (fails ? `, ${fails} fail` : ''));
process.exit(fails ? 1 : 0);
