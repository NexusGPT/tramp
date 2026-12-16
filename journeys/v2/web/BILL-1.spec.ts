// BILL-1: A bill arrives by mail and is approved (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('BILL-1', 'A bill arrives by mail and is approved', [
  { id: 'BILL-1.1', on: 'the bills address mail read' },
  {
    id: 'BILL-1.2', wid: 'W2J-032', actor: 'camille', visible: 'the bill opens',
    run: async (j) => {
      // arrives by: To do › the DT-2026-121 row, which opens Bills on its Drafts tab
      const p = await j.open('camille');
      await j.openRow(p, 'DT-2026-121');
      await expect(p.getByRole('tab', { name: /drafts/i, selected: true }).first()).toBeVisible();
      // sees: DT-2026-121, €412.00, due 14 Dec
      const row = j.row(p, 'DT-2026-121');
      await expect(row).toContainText('€412.00');
      await expect(row).toContainText(/14 Dec/);
      // does: taps the bill
      await j.openRow(p, 'DT-2026-121', '€412.00');
      await j.visible('the bill opens', async () => {
        await expect(p.getByRole('heading', { name: /DT-2026-121|Delvaux/ }).first()).toBeVisible();
        await expect(p.getByRole('button', { name: /^Submit$/i }).first()).toBeVisible();
      });
    },
  },
  {
    id: 'BILL-1.3', wid: 'W2J-033', actor: 'camille', visible: 'the bill waits for Marc',
    run: async (j) => {
      const p = await j.page('camille');
      // sees: two lines with the AI coding "6110 Transport, 72% sure" and the source passage
      await expect(p.getByText(/6110 Transport/)).toHaveCount(2);
      await j.sees(p, '72%');
      // does: accepts; taps Submit
      await j.press(p, /^accept/i);
      await j.press(p, 'Submit');
      await j.visible('the bill waits for Marc', async () => {
        await expect(p.getByText(/wait\w*\s+(for|on)\s+Marc/i).first()).toBeVisible();
        await expect(p.getByRole('button', { name: /^Submit$/i })).toHaveCount(0);
      });
    },
  },
  { id: 'BILL-1.4', on: 'iPhone' },
  {
    id: 'BILL-1.5', wid: 'W2J-034', actor: 'marc', visible: 'the mail and what it made',
    run: async (j) => {
      // arrives by: Bills › Intake
      const p = await j.open('marc');
      await j.menu(p, 'Bills');
      await j.tab(p, 'Intake');
      // sees: the line "1 draft" for that mail
      await j.visible('the mail and what it made', async () => {
        const line = j.row(p, '1 draft');
        await expect(line).toBeVisible();
        await expect(line).toContainText(/factures-aurore|Delvaux|DT-2026-121/);
      });
    },
  },
]);
