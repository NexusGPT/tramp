// The web journey driver of tramp version 2.
//
// One Playwright case per WEB step of docs/JOURNEYS.md (part "Version 2"). Each case stands alone:
//   1. the demo seed is reset (TRAMP_SEED_CMD);
//   2. every earlier step of the journey is replayed in order: a web step through the web app, any other step
//      (iPhone, Slack, extension, a program, a job) through its stand-in (TRAMP_STEP_CMD <step id>);
//   3. the step under test runs: its arrival, what the person sees, what the person does, and its
//      "visible result" cell as the final assertion.
// So a red step never hides the cases after it: each later case replays the red step and is red too,
// with the replayed step named in its failure.
//
// The commands the builders provide are listed in journeys/v2/web/README.md.

import { test, expect, type Browser, type BrowserContext, type Page, type Locator } from '@playwright/test';
import { execSync } from 'node:child_process';

/** A person of the journeys. The key is what TRAMP_SESSION_CMD, TRAMP_LINK_CMD and the logs use. */
export type Person = 'marc' | 'camille' | 'ines' | 'ines-lambert' | 'nadia' | 'julie';

export interface WebStep {
  /** The step id of docs/JOURNEYS.md, e.g. "EXP-1.5". */
  id: string;
  /** The case id, W2J-001..W2J-199, allocated in the order of docs/JOURNEYS.md. */
  wid: string;
  /** The person who acts, from the step's "actor · may" cell. */
  actor: Person;
  /** The step's "visible result" cell, verbatim. The run asserts it last. */
  visible: string;
  /** Arrival, sees, does and the visible-result assertion. */
  run: (j: J) => Promise<void>;
}

export interface OtherStep {
  /** A step that is not on the web app: it runs through TRAMP_STEP_CMD. */
  id: string;
  /** Where it happens, for the logs: iPhone, Slack, extension, a program, a job, the bank. */
  on: string;
}

export type Step = WebStep | OtherStep;

const isWeb = (s: Step): s is WebStep => (s as WebStep).wid !== undefined;

/** Declares one journey: one Playwright case per web step. */
export function journey(id: string, title: string, steps: Step[]): void {
  test.describe(`${id} ${title}`, () => {
    steps.forEach((s, i) => {
      if (!isWeb(s)) return;
      test(`${s.wid} ${s.id} · ${s.visible}`, async ({ browser }) => {
        const j = new J(browser);
        try {
          await test.step('reset the demo seed', () => j.seed());
          for (const p of steps.slice(0, i)) {
            if (isWeb(p)) await test.step(`replay ${p.wid} ${p.id}`, () => p.run(j));
            else await test.step(`stand-in ${p.id} (${p.on})`, () => j.standIn(p.id));
          }
          await test.step(`${s.wid} ${s.id}`, () => s.run(j));
        } finally {
          await j.close();
        }
      });
    });
  });
}

/** Text that a case may look for: a literal (substring, case-insensitive) or a pattern. */
export type Text = string | RegExp;

const anchored = (t: Text): RegExp =>
  typeof t === 'string' ? new RegExp(`^\\s*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') : t;

function run(cmdVar: string, args: string[]): string {
  const cmd = process.env[cmdVar];
  if (!cmd) throw new Error(`blocked: ${cmdVar} is not set (journeys/v2/web/README.md)`);
  const quoted = args.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
  try {
    return execSync(`${cmd} ${quoted}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: Number(process.env.TRAMP_CMD_TIMEOUT_MS ?? 120_000),
    }).trim();
  } catch (e) {
    const err = e as { status?: number; stderr?: string; stdout?: string };
    throw new Error(`${cmdVar} ${args.join(' ')} failed (exit ${err.status}): ${(err.stderr || err.stdout || '').trim().slice(0, 400)}`);
  }
}

/** One run of one case: the browser contexts of the people who act, and the helpers the steps use. */
export class J {
  private contexts = new Map<Person, BrowserContext>();
  private pages = new Map<Person, Page>();

  constructor(private browser: Browser) {}

  async seed(): Promise<void> {
    run('TRAMP_SEED_CMD', []);
  }

  /** A step on another surface (or the needs-first records a web step needs that no listed step makes). */
  async standIn(stepId: string): Promise<void> {
    run('TRAMP_STEP_CMD', [stepId]);
  }

  /**
   * The page of a person. Signed in through TRAMP_SESSION_CMD (a bearer token put where the web app reads it,
   * TRAMP_WEB_TOKEN_KEY in local storage, default "tramp.session", the key web/src/app/session.ts reads), unless signedIn is false.
   */
  async page(who: Person, opts: { signedIn?: boolean } = {}): Promise<Page> {
    const known = this.pages.get(who);
    if (known && !known.isClosed()) return known;
    // The same settings as playwright.config.ts `use`, given here because a context made by hand does not take them.
    const ctx = await this.browser.newContext({
      baseURL: process.env.TRAMP_WEB_URL,
      viewport: { width: 1512, height: 900 },
      locale: 'en-GB',
      timezoneId: 'Europe/Brussels',
      acceptDownloads: true,
    });
    ctx.setDefaultTimeout(Number(process.env.TRAMP_WAIT_MS ?? 10_000));
    if (opts.signedIn !== false) {
      const token = run('TRAMP_SESSION_CMD', [who]);
      if (!token) throw new Error(`TRAMP_SESSION_CMD ${who} printed no token`);
      const key = process.env.TRAMP_WEB_TOKEN_KEY ?? 'tramp.session';
      await ctx.addInitScript(([k, t]) => window.localStorage.setItem(k, t), [key, token] as const);
    }
    const p = await ctx.newPage();
    this.contexts.set(who, ctx);
    this.pages.set(who, p);
    return p;
  }

  /** "opens the app": the web app's first screen, Home. */
  async open(who: Person): Promise<Page> {
    const p = await this.page(who);
    await p.goto('/');
    return p;
  }

  /**
   * Arrival from outside the app: a notice, an invite email, a tab the extension opens. TRAMP_LINK_CMD
   * <person> <step id> prints the address (a path or a full URL) that this outside thing opens for that step.
   */
  async arriveByLink(who: Person, stepId: string, opts: { signedIn?: boolean } = {}): Promise<Page> {
    const p = await this.page(who, opts);
    const link = run('TRAMP_LINK_CMD', [who, stepId]);
    if (!link) throw new Error(`TRAMP_LINK_CMD ${who} ${stepId} printed no address`);
    await p.goto(link);
    return p;
  }

  /** The 6-digit code the last sign-in email to this address carries (from the mail sink). */
  code(email: string): string {
    const c = run('TRAMP_CODE_CMD', [email]);
    if (!/^\d{6}$/.test(c)) throw new Error(`TRAMP_CODE_CMD ${email} printed "${c}", not 6 digits`);
    return c;
  }

  /** "menu › A › B": each entry clicked in the app's navigation. */
  async menu(p: Page, ...names: Text[]): Promise<void> {
    for (const n of names) {
      const nav = p.getByRole('navigation');
      await nav.getByRole('link', { name: anchored(n) }).or(nav.getByRole('button', { name: anchored(n) })).first().click();
    }
  }

  /** A tab of the current screen (a tab, or a link or button standing as one). */
  async tab(p: Page, name: Text): Promise<void> {
    await p.getByRole('tab', { name: anchored(name) }).or(p.getByRole('link', { name: anchored(name) }))
      .or(p.getByRole('button', { name: anchored(name) })).first().click();
  }

  /** The visible dialog when one is open, else the page: a control inside a dialog wins. */
  private async scope(p: Page): Promise<Page | Locator> {
    const d = p.getByRole('dialog').filter({ visible: true });
    return (await d.count()) > 0 ? d.last() : p;
  }

  /** Taps a button (or a link standing as one) by its name. */
  async press(p: Page, name: Text): Promise<void> {
    const s = await this.scope(p);
    await s.getByRole('button', { name: anchored(name) }).or(s.getByRole('link', { name: anchored(name) })).first().click();
  }

  /** Every row of a list or table that holds all the given texts. */
  rows(where: Page | Locator, ...texts: Text[]): Locator {
    let r = where.getByRole('row').or(where.getByRole('listitem')).or(where.getByRole('article'));
    for (const t of texts) r = r.filter({ hasText: t });
    return r;
  }

  /** The first row of a list or table that holds all the given texts. */
  row(where: Page | Locator, ...texts: Text[]): Locator {
    return this.rows(where, ...texts).first();
  }

  /** Opens a row that holds all the texts: its link if it has one, else the row itself. */
  async openRow(where: Page | Locator, ...texts: Text[]): Promise<void> {
    const r = this.row(where, ...texts);
    await expect(r, `a row with ${texts.join(' and ')}`).toBeVisible();
    const link = r.getByRole('link');
    if ((await link.count()) > 0) await link.first().click();
    else await r.click();
  }

  /** Taps a named button on a row; when the row has none, opens the row and taps the button in what opens. */
  async pressOnRow(p: Page, row: Locator, name: Text): Promise<void> {
    await expect(row).toBeVisible();
    const own = row.getByRole('button', { name: anchored(name) });
    if ((await own.count()) > 0) await own.first().click();
    else {
      await row.click();
      await this.press(p, name);
    }
  }

  /** A part of a screen known by its name: a region, a tab panel, a dialog, or a section under a heading. */
  area(p: Page, name: Text): Locator {
    const n = typeof name === 'string' ? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : name;
    return p.getByRole('region', { name: n }).or(p.getByRole('tabpanel', { name: n })).or(p.getByRole('dialog', { name: n }))
      .or(p.locator('section').filter({ has: p.getByRole('heading', { name: n }) })).first();
  }

  /** Types into the field whose label matches, in the open dialog when there is one. */
  async fill(p: Page, label: Text, value: string): Promise<void> {
    const s = await this.scope(p);
    await s.getByLabel(label).or(s.getByRole('textbox', { name: label })).first().fill(value);
  }

  /** Types into the first empty text field (in the open dialog when there is one): for a field the step names by its content. */
  async type(p: Page, value: string): Promise<void> {
    const s = await this.scope(p);
    await s.getByRole('textbox').filter({ visible: true }).first().fill(value);
  }

  /**
   * Picks a value: a visible option, radio, checkbox or button with that name; else the select or combobox labelled
   * `label` is opened and its option chosen.
   */
  async choose(p: Page, label: Text | null, value: Text): Promise<void> {
    const s = await this.scope(p);
    const v = typeof value === 'string' ? new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : value;
    if (label !== null) {
      const lab = s.getByLabel(label).first();
      if ((await lab.count()) > 0 && (await lab.evaluate((e) => e.tagName === 'SELECT'))) {
        const opt = await lab.locator('option', { hasText: v }).first().textContent();
        await lab.selectOption({ label: (opt ?? '').trim() });
        return;
      }
      const combo = s.getByRole('combobox', { name: label });
      if ((await combo.count()) > 0) {
        await combo.first().click();
        await p.getByRole('option', { name: v }).first().click();
        return;
      }
    }
    await s.getByRole('option', { name: v }).or(s.getByRole('radio', { name: v })).or(s.getByRole('checkbox', { name: v }))
      .or(s.getByRole('button', { name: v })).or(s.getByRole('tab', { name: v })).or(s.getByRole('menuitem', { name: v }))
      .first().click();
  }

  /** Ticks a checkbox by its name (in the open dialog when there is one). */
  async tick(p: Page, name: Text): Promise<void> {
    const s = await this.scope(p);
    await s.getByRole('checkbox', { name }).or(s.getByRole('switch', { name })).first().check();
  }

  /** What the person sees: each text visible on the screen (or in the part given). */
  async sees(where: Page | Locator, ...texts: Text[]): Promise<void> {
    for (const t of texts) await expect(where.getByText(t).first(), `sees ${t}`).toBeVisible();
  }

  /** The step's visible result, named as in docs/JOURNEYS.md, asserted last. */
  async visible(cell: string, check: () => Promise<void>): Promise<void> {
    await test.step(`visible result: ${cell}`, check);
  }

  async close(): Promise<void> {
    for (const c of this.contexts.values()) await c.close().catch(() => undefined);
  }
}

export { expect };
