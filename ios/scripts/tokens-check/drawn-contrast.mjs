#!/usr/bin/env node
// drawn-contrast: every text on every drawn iPhone screen in the web look, light and dark, measured from
// the pixels under it against WCAG 2 AA (4.5:1; 3:1 for text of 24 pt, or 18.7 pt bold, and up).
//
// For each phone step of the journeys it opens the drawn screen (mockups/journeys/<screen>.html?at=<step>,
// the web look is the default there), lists every text run inside the phone with its colour, size and
// weight, photographs the screen with the text and again with all text hidden, and keeps the pixels that
// differ between the two photos: those are the glyphs, wherever a transform put them (a tilted stamp).
// The background of a run is the hidden photo at its glyph pixels. The ratio of a run is its
// 10th-percentile ratio over those pixels (so a stray edge pixel does not decide it); its lowest ratio is
// reported beside it. Text over a photo, a glow or a gradient is measured the same way.
//
// Needs: the repo served over http (any static server at its root) and Playwright with Chromium
// (the repository's own `playwright` package after `npm ci`, or PW=<path to playwright/index.js>).
// The drawn screens it measures (mockups/journeys/) are not in this repository: it runs only where they are.
// Run:  node ios/scripts/tokens-check/drawn-contrast.mjs http://127.0.0.1:<port> <out.json>
// Exit 0: every text run passes. Exit 1: each failing run is listed.

import fs from 'node:fs';
import { createRequire } from 'node:module';

const base = (process.argv[2] || '').replace(/\/$/, '');
const out = process.argv[3];
if (!base || !out) { console.error('usage: drawn-contrast.mjs <base url of the repo> <out.json>'); process.exit(2); }
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 470, height: 990 }, deviceScaleFactor: 2 });
await page.goto(`${base}/mockups/journeys/check.html?mode=none`);
const states = await page.evaluate(() => {
  const list = [];
  for (const j of JOURNEYS) for (const s of j.steps) if (s.slug !== 'none' && (SCREENS[s.slug] || {}).app === 'phone') list.push({ id: s.id, slug: s.slug });
  return list;
});

const runs = [];
for (const theme of ['light', 'dark']) {
  for (const st of states) {
    const url = `${base}/mockups/journeys/${st.slug}.html?at=${encodeURIComponent(st.id)}${theme === 'dark' ? '&dark=1' : ''}`;
    await page.goto(url);
    await page.waitForFunction(() => window.__SR && window.__SR.querySelector('.phone'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    const items = await page.evaluate(() => {
      const sr = window.__SR, phone = sr.querySelector('.phone'), pr = phone.getBoundingClientRect();
      const list = [];
      const walker = document.createTreeWalker(sr, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.data.trim()) continue;
        const el = n.parentElement; if (!el || el.closest('style,script')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        let op = 1; for (let e = el; e && e !== sr.host; e = e.parentElement || (e.getRootNode() !== document && e.getRootNode().host)) { op *= Number(getComputedStyle(e).opacity); if (e === phone) break; }
        if (op < 0.05) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        for (const b of r.getClientRects()) {
          const x0 = Math.max(b.left, pr.left), y0 = Math.max(b.top, pr.top), x1 = Math.min(b.right, pr.right), y1 = Math.min(b.bottom, pr.bottom, innerHeight);
          if (x1 - x0 < 2 || y1 - y0 < 2) continue;
          list.push({ text: n.data.trim().slice(0, 48), color: cs.color, op, size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), box: [x0, y0, x1, y1], cls: el.className && String(el.className).slice(0, 40) });
        }
      }
      return list;
    });
    const shown = (await page.screenshot({ type: 'png' })).toString('base64');
    await page.evaluate(() => {
      const hide = document.createElement('style'); hide.id = '__hide';
      hide.textContent = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}';
      window.__SR.appendChild(hide);
    });
    const shot = (await page.screenshot({ type: 'png' })).toString('base64');
    const measured = await page.evaluate(async ({ shot, shown, items }) => {
      window.__SR.getElementById('__hide')?.remove();
      const pixels = async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
        return { w: img.width, data: cx.getImageData(0, 0, img.width, img.height).data };
      };
      const bgImg = await pixels(shot), fgImg = await pixels(shown);
      const k = bgImg.w / innerWidth;
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const parse = (c) => { const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
      return items.map((it) => {
        const tc = parse(it.color); if (!tc) return { ...it, ratio: null };
        const a = tc[3] * it.op;
        const [x0, y0, x1, y1] = it.box.map((v) => Math.round(v * k));
        const ratios = [];
        let glyph = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const i = (y * bgImg.w + x) * 4, b = bgImg.data, f = fgImg.data;
          if (Math.abs(b[i] - f[i]) + Math.abs(b[i + 1] - f[i + 1]) + Math.abs(b[i + 2] - f[i + 2]) < 24) continue; // not a glyph pixel
          glyph++;
          const bg = [b[i], b[i + 1], b[i + 2]];
          const fg = [0, 1, 2].map((c) => tc[c] * a + bg[c] * (1 - a));
          const l1 = L(fg), l2 = L(bg);
          ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
        }
        if (!ratios.length) return { ...it, glyph, ratio: 1, lowest: 1, note: 'no glyph pixel differs from its ground: the text cannot be seen' };
        ratios.sort((p, q) => p - q);
        return { ...it, glyph, ratio: ratios[Math.floor(ratios.length * 0.1)], lowest: ratios[0] };
      });
    }, { shot, shown, items });
    for (const m of measured) {
      const large = m.size >= 24 || (m.size >= 18.66 && m.weight >= 700);
      runs.push({ theme, step: st.id, screen: st.slug, ...m, bar: large ? 3 : 4.5, pass: m.ratio !== null && m.ratio >= (large ? 3 : 4.5) });
    }
  }
}
await browser.close();

const fails = runs.filter((r) => !r.pass);
fs.writeFileSync(out, JSON.stringify({ base, states: states.length, themes: 2, runs: runs.length, fails: fails.length, results: runs }, null, 1));
for (const f of fails) console.log(`FAIL ${f.theme} ${f.step} ${f.screen}  ${f.ratio && f.ratio.toFixed(2)}:1 (lowest ${f.lowest && f.lowest.toFixed(2)})  "${f.text}"  ${f.size}px/${f.weight} ${f.color} .${f.cls}`);
const per = (t) => runs.filter((r) => r.theme === t);
console.log(`drawn-contrast: ${states.length} phone steps x 2 themes; ${runs.length - fails.length} of ${runs.length} text runs pass WCAG AA` +
  ` (light ${per('light').filter((r) => r.pass).length}/${per('light').length}, dark ${per('dark').filter((r) => r.pass).length}/${per('dark').length})`);
process.exit(fails.length ? 1 : 0);
