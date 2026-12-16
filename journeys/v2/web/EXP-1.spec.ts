// EXP-1: Lucas completes a meal expense, Inès approves (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('EXP-1', 'Lucas completes a meal expense, Inès approves', [
  { id: 'EXP-1.1', on: 'iPhone' },
  { id: 'EXP-1.2', on: 'iPhone' },
  { id: 'EXP-1.3', on: 'iPhone' },
  { id: 'EXP-1.4', on: 'iPhone' },
  {
    id: 'EXP-1.5', wid: 'W2J-001', actor: 'ines', visible: 'the expense leaves "Ready to approve"',
    run: async (j) => {
      // arrives by: notice › sent at EXP-1.4
      const p = await j.arriveByLink('ines', 'EXP-1.5');
      const ready = j.area(p, 'Ready to approve');
      const row = j.row(ready, 'Brasserie du Parc');
      // sees: under "Ready to approve": the AI verdict approve, with the passage "Memo needed for meals"
      await expect(row).toBeVisible();
      await j.sees(ready, 'Memo needed for meals');
      // does: taps Approve
      await j.pressOnRow(p, row, 'Approve');
      await j.visible('the expense leaves "Ready to approve"', async () => {
        await expect(ready.getByText('Brasserie du Parc')).toHaveCount(0);
        await expect(ready, 'positive control: the "Ready to approve" part is still on screen').toBeVisible();
      });
    },
  },
]);
