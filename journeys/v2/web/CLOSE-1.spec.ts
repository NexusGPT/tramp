// CLOSE-1: Marc closes October for Centre Aurore (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';
import { statSync } from 'node:fs';
import type { Page } from '@playwright/test';

const closeButton = (p: Page) => p.getByRole('button', { name: /^Close October$/i }).first();

journey('CLOSE-1', 'Marc closes October for Centre Aurore', [
  {
    id: 'CLOSE-1.1', wid: 'W2J-027', actor: 'marc', visible: 'Close of a month opens',
    run: async (j) => {
      // arrives by: menu › Group
      const p = await j.open('marc');
      await j.menu(p, 'Group');
      // sees: Aurore "October: closing, 1 left"; Lumen "closed 6 Nov"
      await expect(j.row(p, /Aurore/)).toContainText('October: closing, 1 left');
      await expect(j.row(p, /Lumen/)).toContainText('closed 6 Nov');
      // does: clicks Aurore
      await j.openRow(p, /Aurore/, 'October: closing, 1 left');
      await j.visible('Close of a month opens', async () => {
        await expect(p.getByRole('heading', { name: /Aurore/ }).first()).toBeVisible();
        await expect(closeButton(p)).toBeVisible();
      });
    },
  },
  {
    id: 'CLOSE-1.2', wid: 'W2J-028', actor: 'marc', visible: 'Close stays disabled',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: 57 of 58 matched; statement balanced; accrual draft; written tasks 2 of 4 approved; Close disabled
      await j.sees(p, '57 of 58', /balanced/i, /draft/i, '2 of 4');
      await j.visible('Close stays disabled', async () => {
        await expect(closeButton(p)).toBeVisible();
        await expect(closeButton(p)).toBeDisabled();
      });
    },
  },
  { id: 'CLOSE-1.3', on: 'iPhone' },
  { id: 'CLOSE-1.4', on: 'iPhone' },
  { id: 'CLOSE-1.5', on: 'iPhone' },
  {
    id: 'CLOSE-1.6', wid: 'W2J-029', actor: 'marc', visible: '4 of 4 tasks approved',
    run: async (j) => {
      // arrives by: the two done tasks, on the same screen after Camille's work on her iPhone
      const p = await j.page('marc');
      await p.reload();
      // sees: the two tasks Camille marked done on I1; does: approves both
      const done = j.rows(p, /Camille/, /done/i).filter({ has: p.getByRole('button', { name: /^Approve$/i }) });
      await expect(done).toHaveCount(2);
      for (let k = 0; k < 2; k++) {
        await j.rows(p, /Camille/, /done/i).getByRole('button', { name: /^Approve$/i }).first().click();
      }
      await j.visible('4 of 4 tasks approved', async () => {
        await j.sees(p, '4 of 4');
      });
    },
  },
  {
    id: 'CLOSE-1.7', wid: 'W2J-030', actor: 'marc', visible: '"October closed · 17 Nov 2026 · Marc"',
    run: async (j) => {
      // needs first: accruals synced ← CLOSE-2.3; reconciliation matched ← CLOSE-3.4 (later journeys, not steps of this one)
      await j.standIn('CLOSE-1.7:needs');
      const p = await j.page('marc');
      await p.reload();
      // sees: every line green; does: clicks Close October; confirms
      await expect(closeButton(p)).toBeEnabled();
      await closeButton(p).click();
      await j.press(p, /^(close october|close|confirm)$/i);
      await j.visible('"October closed · 17 Nov 2026 · Marc"', async () => {
        await expect(p.getByText('October closed · 17 Nov 2026 · Marc').first()).toBeVisible();
      });
    },
  },
  {
    id: 'CLOSE-1.8', wid: 'W2J-031', actor: 'marc', visible: 'the file downloads',
    run: async (j) => {
      const p = await j.page('marc');
      // arrives by: the close package; does: downloads it
      const got = p.waitForEvent('download');
      await p.getByRole('button', { name: /close package/i }).or(p.getByRole('link', { name: /close package/i })).first().click();
      const d = await got;
      await j.visible('the file downloads', async () => {
        const path = await d.path();
        expect(d.suggestedFilename()).not.toBe('');
        expect(statSync(path).size, 'the close package is not empty').toBeGreaterThan(0);
      });
    },
  },
]);
