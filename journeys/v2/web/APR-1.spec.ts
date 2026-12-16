// APR-1: The Delvaux bill, two approvers, phone then web (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';
import type { Page } from '@playwright/test';

const panel = (p: Page) =>
  p.getByRole('complementary').or(p.getByRole('dialog')).filter({ has: p.getByRole('button', { name: /^Approve$/i }) }).first();

journey('APR-1', 'The Delvaux bill, two approvers, phone then web', [
  { id: 'APR-1.1', on: 'iPhone' },
  { id: 'APR-1.2', on: 'iPhone' },
  {
    id: 'APR-1.3', wid: 'W2J-039', actor: 'marc', visible: 'the approval panel opens',
    run: async (j) => {
      // arrives by: notice › sent at APR-1.2
      const p = await j.arriveByLink('marc', 'APR-1.3');
      // sees: the bill at step 2 of 2, 0 days waiting
      const row = j.row(p, /Delvaux/, '€1,633.46');
      await expect(row).toContainText(/step 2 of 2/i);
      await expect(row).toContainText(/0 days/);
      // does: opens the side panel
      await row.click();
      await j.visible('the approval panel opens', async () => {
        await expect(panel(p)).toBeVisible();
        await expect(panel(p)).toContainText(/Delvaux/);
      });
    },
  },
  {
    id: 'APR-1.4', wid: 'W2J-040', actor: 'marc', visible: 'the bill is to pay; Pay of v1 J3 follows',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: Camille's approval with its time
      await expect(panel(p)).toContainText(/Camille/);
      await expect(panel(p)).toContainText(/\d{1,2}:\d{2}/);
      // does: taps Approve
      await panel(p).getByRole('button', { name: /^Approve$/i }).click();
      await j.visible('the bill is to pay; Pay of v1 J3 follows', async () => {
        await expect(p.getByText(/to pay/i).first()).toBeVisible();
        await expect(j.rows(p, /Delvaux/, '€1,633.46').getByRole('button', { name: /^Approve$/i }), 'nothing left to approve on this bill').toHaveCount(0);
      });
    },
  },
]);
