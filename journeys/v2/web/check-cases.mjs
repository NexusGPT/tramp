#!/usr/bin/env node
// Checks that the web journey cases cover docs/JOURNEYS.md (part "Version 2") one to one:
//   every web step (its screen cell names a `<slug>-web` screen) has exactly one case;
//   no case names a step that is not a web step;
//   every case id is unique and lies in W2J-001..W2J-199;
//   every non-web step of a journey that has a case is listed in that journey's spec, in the journey's order.
// Exit 0 and one line "CASES OK: <n> web steps, <n> cases" when all hold; else one line per gap and exit 1.
// With --table it also prints the id table (case id, step id, screen) used by the README.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const md = readFileSync(join(root, 'docs', 'JOURNEYS.md'), 'utf8').split('\n');

const start = md.findIndex((l) => l.startsWith('# Version 2'));
const end = md.findIndex((l) => l.startsWith('## Screens to draw'));
if (start < 0 || end < 0) {
  console.log('CASES RED: docs/JOURNEYS.md has no "# Version 2" part or no "## Screens to draw" part');
  process.exit(1);
}

const steps = []; // { journey, id, screen, web }
let journey = null;
for (const line of md.slice(start, end)) {
  const h = line.match(/^## ([A-Z]+-\d+): /);
  if (h) { journey = h[1]; continue; }
  const r = line.match(/^\| ([A-Z]+-\d+\.\d+) \|/);
  if (!r || !journey) continue;
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(' | ').map((c) => c.trim());
  const screen = cells[2] ?? '';
  steps.push({ journey, id: r[1], screen, web: /`[a-z0-9-]+-web`/.test(screen) });
}

const cases = []; // { file, id, wid }
const listed = new Map(); // journey -> step ids in spec order
for (const f of readdirSync(here).filter((n) => n.endsWith('.spec.ts')).sort()) {
  const src = readFileSync(join(here, f), 'utf8');
  const ids = [];
  for (const m of src.matchAll(/\{\s*id: '([A-Z]+-\d+\.\d+)'(?:,\s*wid: '(W2J-\d{3})')?/g)) {
    ids.push(m[1]);
    if (m[2]) cases.push({ file: f, id: m[1], wid: m[2] });
  }
  listed.set(f.replace(/\.spec\.ts$/, ''), ids);
}

const gaps = [];
const web = steps.filter((s) => s.web);
for (const s of web) {
  const n = cases.filter((c) => c.id === s.id).length;
  if (n !== 1) gaps.push(`${s.id} (${s.screen}) has ${n} cases, needs exactly 1`);
}
for (const c of cases) {
  const s = steps.find((x) => x.id === c.id);
  if (!s) gaps.push(`${c.wid} names ${c.id}, which is not a step of docs/JOURNEYS.md`);
  else if (!s.web) gaps.push(`${c.wid} names ${c.id}, which is not a web step (${s.screen})`);
  const k = Number(c.wid.slice(4));
  if (k < 1 || k > 199) gaps.push(`${c.wid} lies outside W2J-001..W2J-199`);
}
const wids = cases.map((c) => c.wid);
for (const w of new Set(wids)) if (wids.filter((x) => x === w).length > 1) gaps.push(`${w} is used by more than one case`);
for (const j of new Set(web.map((s) => s.journey))) {
  const want = steps.filter((s) => s.journey === j).map((s) => s.id);
  const got = listed.get(j);
  if (!got) { gaps.push(`${j} has web steps but no file ${j}.spec.ts`); continue; }
  const lastCase = Math.max(...web.filter((s) => s.journey === j).map((s) => want.indexOf(s.id)));
  const needed = want.slice(0, lastCase + 1);
  if (JSON.stringify(got.slice(0, needed.length)) !== JSON.stringify(needed))
    gaps.push(`${j}.spec.ts lists ${got.join(', ')}; the journey's steps up to its last web step are ${needed.join(', ')}`);
}

if (process.argv.includes('--table')) {
  console.log('| case | step | screen |');
  console.log('|---|---|---|');
  for (const c of [...cases].sort((a, b) => a.wid.localeCompare(b.wid))) {
    const s = steps.find((x) => x.id === c.id);
    console.log(`| ${c.wid} | ${c.id} | ${s ? s.screen.replace(/\|/g, '/') : '?'} |`);
  }
}

if (gaps.length) {
  for (const g of gaps) console.log(`CASES RED: ${g}`);
  process.exit(1);
}
console.log(`CASES OK: ${web.length} web steps in ${new Set(web.map((s) => s.journey)).size} journeys, ${cases.length} cases`);
