// metric-checks: the card, button, menu, document and type values the web look sets (phone-web.js
// lines 22-92), against TrampMetrics.swift and TrampFont.swift. Called by tokens-check.mjs.

import { drawing, swift, num, fail, check, swiftEnumValues } from './check-lib.mjs';

export function metricChecks() {
  const M = swiftEnumValues(swift.metrics);
  const T = swiftEnumValues(swift.font);
  const px = (re, label) => { const m = drawing.match(re); if (!m) fail('no drawn value for ' + label); return num(m[1]); };
  const weightOf = { 600: 'semibold', 500: 'medium', 400: 'regular' };
  const tracking = (name) => num((swift.font.match(new RegExp(`static let ${name}: CGFloat = (-?[\\d.]+)`)) || [])[1]);

  const cardRadius = px(/\.wl \.night:not\(\.pho\),[^{]*\{[^}]*border-radius:(\d+)px/, 'card radius');
  for (const k of ['card', 'row', 'hero']) check(`radius ${k} = the one card radius`, cardRadius, M['TrampMetrics.Radius.' + k]);
  const button = px(/\.wl \.btn\{height:(\d+)px/, 'button');
  check('button height', button, M['TrampMetrics.Size.button']);
  check('button radius = half the height (capsule)', button / 2, M['TrampMetrics.Radius.button']);
  check('action pill height', px(/\.wl \.act \.p\{[^}]*height:(\d+)px/, 'action pill'), M['TrampMetrics.Size.actionPill']);
  check('menu height', px(/\.wl \.nav\{[^}]*height:(\d+)px/, 'menu height'), M['TrampMetrics.Size.navHeight']);
  check('menu padding', px(/\.wl \.nav\{[^}]*padding:(\d+)px/, 'menu padding'), M['TrampMetrics.Size.navPadding']);
  check('menu gap', px(/\.wl \.nav\{[^}]*gap:(\d+)px/, 'menu gap'), M['TrampMetrics.Space.xxs']);
  check('menu item width', px(/\.wl \.nav>div\{width:(\d+)px/, 'menu item width'), M['TrampMetrics.Size.navItemWidth']);
  check('menu item height', px(/\.wl \.nav>div\{[^}]*height:(\d+)px/, 'menu item height'), M['TrampMetrics.Size.navItem']);
  check('menu icon', px(/\.wl \.nav>div \.i\{width:(\d+)px/, 'menu icon'), M['TrampMetrics.Size.navIcon']);
  check('menu label', { size: px(/\.wl \.nav>div\{[^}]*font-size:(\d+)px/, 'menu label'), weight: weightOf[px(/\.wl \.nav>div\{[^}]*font-weight:(\d+)/, 'menu weight')] }, T['TrampType.navLabel']);
  check('document well height', px(/\.wl \.dcard \.inv\{height:(\d+)px/, 'well height'), M['TrampMetrics.Size.well']);
  check('document well radius', px(/\.wl \.dcard \.inv\{[^}]*border-radius:(\d+)px/, 'well radius'), M['TrampMetrics.Radius.well']);
  check('document paper width', px(/\.wl \.inv \.sh\{[^}]*width:(\d+)px/, 'paper width'), M['TrampMetrics.Size.paperWidth']);
  check('document paper height', px(/\.wl \.inv \.sh\{[^}]*height:(\d+)px/, 'paper height'), M['TrampMetrics.Size.paperHeight']);
  check('document paper radius', px(/\.wl \.inv \.sh\{[^}]*border-radius:(\d+)px/, 'paper radius'), M['TrampMetrics.Radius.paper']);
  check('state dot', px(/::before\{content:"";display:inline-block;width:(\d+)px/, 'dot'), M['TrampMetrics.Size.stateDot']);
  check('progress bar height', px(/\.wl \.bar \.f,[^{]*\{height:(\d+)px/, 'bar'), M['TrampMetrics.Size.bar']);

  const big = px(/\.wl \.big\{font-size:(\d+)px/, 'big');
  check('hero amount', { size: big, weight: weightOf[px(/\.wl \.big\{[^}]*font-weight:(\d+)/, 'big weight')] }, T['TrampType.heroAmount']);
  check('hero amount tracking (-.02em)', -0.02 * big, tracking('heroTracking'));
  check('hero cents', { size: px(/\.wl \.big \.c,[^{]*\{font-size:(\d+)px/, 'cents'), weight: weightOf[px(/\.wl \.big \.c,[^{]*\{[^}]*font-weight:(\d+)/, 'cents weight')] }, T['TrampType.heroCents']);
  const big5 = px(/\.wl \.rev \.big5\{font-size:(\d+)px/, 'big5');
  check('display', big5, (T['TrampType.display'] || {}).size);
  check('display tracking (-.02em)', -0.02 * big5, tracking('displayTracking'));
  const lab = px(/\.wl \.lab,\.wl \.lab2\{font-size:(\d+)px/, 'label');
  check('label', lab, (T['TrampType.label'] || {}).size);
  check('label tracking (.06em)', Math.round(0.06 * lab * 100) / 100, tracking('labelTracking'));
  check('section heading', { size: px(/\.wl \.sec h2,[^{]*\{font-size:(\d+)px/, 'section'), weight: 'medium' }, T['TrampType.section']);
}
