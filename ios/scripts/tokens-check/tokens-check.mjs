#!/usr/bin/env node
// tokens-check: the phone's design tokens equal the drawn web look, value for value.
//
// The drawing is mockups/journeys/phone-web.js (the phone follows the
// web's branding). This compares every colour (light and dark, as hue/saturation/lightness), every
// shadow layer, the ground glow, the document paper, and the card, button, menu, document and type
// values (metric-checks.mjs). It also checks that every colour variable AND every colour literal of the
// drawing has a token, and that each token name with no variable of its own points at one that has.
//
// Run: node ios/Tramp/DesignSystem/Tokens/Check/tokens-check.mjs   (from anywhere; no packages)
// Exit 0: every check passes. Exit 1: each failing check is listed. Exit 2: a file could not be parsed.

import { drawing, light, dark, drawn, drawnLiterals, table, alias, brand, swiftLiterals, swift, num, fail,
  parseHsl, parseSwiftHsl, layers, shadowVar, swiftLayers, check, report } from './check-lib.mjs';
import { metricChecks } from './metric-checks.mjs';

check('TrampTokens.swift holds the colour table as HSL pairs', true, Object.keys(table).length >= 10);

// 1. every colour variable of the drawing has a token of the same name and the same value, per theme
const brandMap = { cy: 'cy', cy2: 'cy2', inkc: 'ink' };
for (const theme of ['light', 'dark']) {
  for (const [name, value] of Object.entries(drawn[theme])) {
    if (name in brandMap) continue;
    check(`colour ${theme} --${name}`, value, table[name] ? table[name][theme] : 'missing');
  }
}
// 2. the brand colours: the same in both themes in the drawing, and in the tokens
for (const [cssName, swiftName] of Object.entries(brandMap)) {
  check(`brand light=dark --${cssName}`, drawn.light[cssName], drawn.dark[cssName]);
  check(`brand --${cssName} -> ${swiftName}`, drawn.light[cssName], brand[swiftName] || 'missing');
}
// 3. a token with no variable of its own is an alias of one that has (nav, glass, the old cyan text)
for (const [name, target] of Object.entries(alias)) {
  check(`alias ${name} -> ${target} exists in the drawing`, true, target in drawn.light && target in drawn.dark);
  check(`alias ${name} has no HSL pair of its own`, false, name in table);
}
// 4. no token pair is left that the drawing does not name (an orphan value is a second look)
for (const name of Object.keys(table)) check(`token ${name} is a drawing variable`, true, name in drawn.light && name in drawn.dark);
// 5. one place for colour: every hsl() literal written anywhere in the drawing is a token value
for (const lit of drawnLiterals) check(`drawing colour hsl(${lit}) has a token`, true, swiftLiterals.has(lit));

// 6. shadows: the three steps, light and dark, layer by layer
for (const step of ['sh1', 'shadow', 'sh3']) {
  check(`shadow light --${step}`, shadowVar(light, step), swiftLayers(swift.shadow, step, 'light'));
  check(`shadow dark --${step}`, shadowVar(dark, step), swiftLayers(swift.shadow, step, 'dark'));
}
{ // the main action: inset highlight plus two drop layers (the same in both themes)
  const m = drawing.match(/\.wl \.btn\.m,[^{]*\{[^}]*box-shadow:([^!]*)!important/);
  if (!m) fail('no main-action shadow');
  const ls = layers(m[1]), inset = ls.filter((x) => x.inset), drops = ls.filter((x) => !x.inset);
  check('main action drop layers, light', drops, swiftLayers(swift.shadow, 'mainGlow', 'light'));
  check('main action drop layers, dark', drops, swiftLayers(swift.shadow, 'mainGlow', 'dark'));
  const hl = swift.shadow.match(/static let mainHighlight = (HSL\([^)]*\))/);
  check('main action inset highlight colour', inset[0] && inset[0].c, hl ? parseSwiftHsl(hl[1]) : 'missing');
  check('main action inset highlight offset', inset[0] && inset[0].y, num((swift.shadow.match(/static let mainHighlightY: CGFloat = ([\d.]+)/) || [])[1]));
}
{ // the document well: one inset layer
  const m = drawing.match(/\.wl \.dcard \.inv\{[^}]*box-shadow:inset ([^;}]*)/);
  if (!m) fail('no document well');
  const want = layers(m[1])[0];
  const got = swift.shadow.match(/static let wellInset = Layer\(y:\s*([\d.]+),\s*blur:\s*([\d.]+),\s*(HSL\([^)]*\))\)/);
  check('document well inset', { y: want.y, blur: want.blur, c: want.c }, got ? { y: num(got[1]), blur: num(got[2]), c: parseSwiftHsl(got[3]) } : 'missing');
}
// 7. the ground glow (--aur): three colours per theme, laid at opacity .45 over the top 320 points
for (const theme of ['light', 'dark']) {
  const aur = (theme === 'light' ? light : dark).match(/--aur:([^}]*)$/s)[1];
  const want = [...aur.matchAll(/hsl\(([^)]*)\)/g)].map((m) => parseHsl(m[1]));
  const line = swift.shadow.split('\n').find((l) => l.trim().startsWith(`static let ${theme}: [HSL]`));
  check(`ground glow ${theme}`, want, line ? [...line.matchAll(/HSL\([^)]*\)/g)].map((m) => parseSwiftHsl(m[0])) : 'missing');
}
{
  const m = drawing.match(/\.wl \.screen::before\{[^}]*height:(\d+)px;[^}]*opacity:([\d.]+)/);
  check('ground glow height', num(m[1]), num((swift.shadow.match(/static let height: CGFloat = ([\d.]+)/) || [])[1]));
  check('ground glow opacity', num(m[2]), num((swift.shadow.match(/static let opacity: Double = ([\d.]+)/) || [])[1]));
}
// 8. named literals: the amber dot, the document paper and its stamp edge
const literal = (re, label) => { const m = drawing.match(re); if (!m) fail('no drawn ' + label); return parseHsl(m[1]); };
check('amber dot', literal(/\.wl \.bar \.s\.a\{background:hsl\(([^)]*)\)/, 'amber dot'), brand.waitDot || 'missing');
check('paper', literal(/\.wl \.inv \.sh\{[^}]*background:hsl\(([^)]*)\)/, 'paper'), brand.paper || 'missing');
check('paper ink', literal(/\.wl \.inv \.sh\{[^}]*;color:hsl\(([^)]*)\)/, 'paper ink'), brand.paperInk || 'missing');
check('paper bars', literal(/\.wl \.inv \.sh \.lg2 span\{background:hsl\(([^)]*)\)/, 'paper bars'), brand.paperBar || 'missing');
check('paper lines', literal(/\.wl \.inv \.sh i\{background:hsl\(([^)]*)\)/, 'paper lines'), brand.paperLine || 'missing');
check('stamp edge', literal(/\.wl \.inv \.stamp\{border-color:hsl\(([^)]*)\)/, 'stamp edge'), brand.stampEdge || 'missing');

metricChecks();
report();
