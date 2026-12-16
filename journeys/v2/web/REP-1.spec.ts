// REP-1: Marc builds a report and saves it (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';
import type { Page } from '@playwright/test';

const heading = (p: Page, name: RegExp) => p.getByRole('heading', { name }).first();

journey('REP-1', 'Marc builds a report and saves it', [
  {
    id: 'REP-1.1', wid: 'W2J-005', actor: 'marc', visible: 'Reports home opens',
    run: async (j) => {
      // arrives by: opens the app
      const p = await j.open('marc');
      // sees: his To do across the three centres
      await j.sees(p, /Aurore/, /Lumen/, /Cobalt/);
      // does: clicks the menu entry Reports
      await j.menu(p, 'Reports');
      await j.visible('Reports home opens', async () => {
        await expect(heading(p, /^\s*Reports\s*$/i)).toBeVisible();
      });
    },
  },
  {
    id: 'REP-1.2', wid: 'W2J-006', actor: 'marc', visible: 'the empty dashboard opens',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: Built-in, and "No dashboard yet"
      await j.sees(p, 'Built-in', 'No dashboard yet');
      // does: clicks New dashboard; types "Monthly close"
      await j.press(p, 'New dashboard');
      await j.type(p, 'Monthly close');
      await p.keyboard.press('Enter');
      await j.visible('the empty dashboard opens', async () => {
        await expect(heading(p, /Monthly close/)).toBeVisible();
        await expect(p.getByRole('button', { name: /^Add report$/i }).first()).toBeVisible();
      });
    },
  },
  {
    id: 'REP-1.3', wid: 'W2J-007', actor: 'marc', visible: 'the report builder opens',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: an empty dashboard
      await expect(heading(p, /Monthly close/)).toBeVisible();
      // does: clicks Add report, then Build
      await j.press(p, 'Add report');
      await j.press(p, 'Build');
      await j.visible('the report builder opens', async () => {
        await expect(heading(p, /report builder/i).or(p.getByRole('dialog', { name: /report builder/i })).first()).toBeVisible();
      });
    },
  },
  {
    id: 'REP-1.4', wid: 'W2J-008', actor: 'marc', visible: 'the bar chart',
    run: async (j) => {
      const p = await j.page('marc');
      // does: picks Spending, sum of amount, by entity then supplier, October 2026, bar
      await j.choose(p, /data|source|what/i, /^Spending$/i);
      await j.choose(p, /measure|value|sum/i, /sum of amount/i);
      await j.choose(p, /group|by|break/i, /entity/i);
      await j.choose(p, /then|second|break/i, /supplier/i);
      await j.choose(p, /period|month|date/i, /October 2026/i);
      await j.choose(p, /chart|show|as/i, /^bar/i);
      // sees: Aurore's bar holds Garage Nordique €1,731.40
      await j.visible('the bar chart', async () => {
        await expect(p.getByRole('img', { name: /bar/i }).or(p.locator('svg[role=img], [role=figure], canvas')).first()).toBeVisible();
        await j.sees(p, /Aurore/, /Garage Nordique/, '€1,731.40');
      });
    },
  },
  {
    id: 'REP-1.5', wid: 'W2J-009', actor: 'marc', visible: 'W2 shows the report card',
    run: async (j) => {
      const p = await j.page('marc');
      // does: clicks Save
      await j.press(p, 'Save');
      await j.visible('W2 shows the report card', async () => {
        await expect(heading(p, /Monthly close/)).toBeVisible();
        await expect(j.row(p, /Spending/).or(p.getByRole('figure')).or(p.getByRole('article')).first()).toBeVisible();
        await expect(heading(p, /report builder/i), 'the builder is closed').toHaveCount(0);
      });
    },
  },
  {
    id: 'REP-1.6', wid: 'W2J-010', actor: 'marc', visible: 'the payment opens',
    run: async (j) => {
      const p = await j.page('marc');
      // arrives by: Aurore's bar on the card
      await p.getByRole('button', { name: /Aurore/ }).or(p.getByRole('link', { name: /Aurore/ }))
        .or(p.getByRole('img', { name: /Aurore/ })).first().click();
      // sees: the payments behind Aurore's bar, Garage Nordique €1,731.40 among them
      const gn = j.row(p, 'Garage Nordique', '€1,731.40');
      await expect(gn).toBeVisible();
      // does: clicks Garage Nordique
      await j.openRow(p, 'Garage Nordique', '€1,731.40');
      await j.visible('the payment opens', async () => {
        await expect(heading(p, /Garage Nordique/)).toBeVisible();
      });
    },
  },
  {
    id: 'REP-1.7', wid: 'W2J-011', actor: 'marc', visible: "the payment's open item",
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the payment of 17 Oct, 31 days late, its invoice missing
      await j.sees(p, '17 Oct', /31 days/, /missing/i);
      // does: goes on with v1 J1 or v1 J2 (that journey has its own tests)
      await j.visible("the payment's open item", async () => {
        await expect(heading(p, /Garage Nordique/)).toBeVisible();
        await j.sees(p, '€1,731.40', /missing/i);
      });
    },
  },
]);
