// SYNC-2: Nadia sends October to the books and fixes one failure (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';
import type { Page } from '@playwright/test';

const failedTab = (p: Page) => p.getByRole('tab', { name: /failed/i }).or(p.getByRole('link', { name: /^failed/i })).first();

journey('SYNC-2', 'Nadia sends October to the books and fixes one failure', [
  {
    id: 'SYNC-2.1', wid: 'W2J-021', actor: 'nadia', visible: 'the 41 ready items',
    run: async (j) => {
      // arrives by: menu › Accounting › Sync
      const p = await j.open('nadia');
      await j.menu(p, 'Accounting', 'Sync');
      // sees: Ready tab, entity chip "All": 41 items of Aurore and Lumen, Garage Nordique €1,731.40 paid 17 Oct with its document
      await expect(p.getByRole('tab', { name: /ready/i, selected: true }).first()).toBeVisible();
      await j.sees(p, /^\s*All\s*$/);
      const gn = j.row(p, 'Garage Nordique', '€1,731.40');
      await expect(gn).toContainText('17 Oct');
      await j.visible('the 41 ready items', async () => {
        await expect(p.getByRole('tab', { name: /ready/i }).first()).toContainText('41');
      });
    },
  },
  {
    id: 'SYNC-2.2', wid: 'W2J-022', actor: 'nadia', visible: '"40 synced, 1 failed"',
    run: async (j) => {
      const p = await j.page('nadia');
      // does: taps Sync all; sees: progress
      await j.press(p, 'Sync all');
      await j.visible('"40 synced, 1 failed"', async () => {
        await expect(p.getByText('40 synced, 1 failed').first()).toBeVisible({ timeout: 60_000 });
      });
    },
  },
  {
    id: 'SYNC-2.3', wid: 'W2J-023', actor: 'nadia', visible: 'the link to Odoo',
    run: async (j) => {
      const p = await j.page('nadia');
      // arrives by: the summary
      await p.getByText('40 synced, 1 failed').first().click();
      // sees: Garage Nordique "Synced 17 Nov · Open in Odoo" (what Odoo itself shows is outside the web app)
      const gn = j.row(p, 'Garage Nordique');
      await expect(gn).toContainText(/Synced 17 Nov/);
      await j.visible('the link to Odoo', async () => {
        await expect(gn.getByRole('link', { name: /Open in Odoo/i })).toBeVisible();
      });
    },
  },
  {
    id: 'SYNC-2.4', wid: 'W2J-024', actor: 'nadia', visible: 'the movement opens',
    run: async (j) => {
      const p = await j.page('nadia');
      // arrives by: Failed
      await failedTab(p).click();
      // sees: one Lumen row: "Odoo: account 612000 is archived"
      await expect(j.rows(p, 'is archived')).toHaveCount(1);
      // does: opens the row
      await j.openRow(p, /Lumen/, 'Odoo: account 612000 is archived');
      await j.visible('the movement opens', async () => {
        await expect(p.getByRole('combobox', { name: /account/i }).or(p.getByLabel(/account/i)).first()).toBeVisible();
        await j.sees(p, '612000');
      });
    },
  },
  {
    id: 'SYNC-2.5', wid: 'W2J-025', actor: 'nadia', visible: 'the new account on the line',
    run: async (j) => {
      const p = await j.page('nadia');
      // does: changes the account to 611000
      await j.choose(p, /account/i, /611000/);
      const save = p.getByRole('button', { name: /^Save$/i });
      if ((await save.count()) > 0) await save.first().click();
      await j.visible('the new account on the line', async () => {
        await j.sees(p, '611000');
        await expect(p.getByRole('combobox', { name: /account/i }).or(p.getByLabel(/account/i)).first()).not.toContainText('612000');
      });
    },
  },
  {
    id: 'SYNC-2.6', wid: 'W2J-026', actor: 'nadia', visible: 'the row leaves Failed',
    run: async (j) => {
      const p = await j.page('nadia');
      // arrives by: back to Failed
      if ((await failedTab(p).count()) === 0) await p.goBack();
      await failedTab(p).click();
      // sees: the Lumen row
      const row = j.row(p, /Lumen/, /612000|611000/);
      // does: taps Retry
      await j.pressOnRow(p, row, 'Retry');
      await j.visible('the row leaves Failed', async () => {
        await expect(j.rows(p, /Lumen/, /612000|611000/)).toHaveCount(0);
        await expect(failedTab(p), 'positive control: the Failed tab is still on screen').toBeVisible();
      });
    },
  },
]);
