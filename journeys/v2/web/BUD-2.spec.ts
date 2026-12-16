// BUD-2: The Delvaux bill meets the budget (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('BUD-2', 'The Delvaux bill meets the budget', [
  { id: 'BUD-2.1', on: 'iPhone' },
  { id: 'BUD-2.2', on: 'iPhone' },
  { id: 'BUD-2.3', on: 'iPhone' },
  { id: 'BUD-2.4', on: 'iPhone' },
  { id: 'BUD-2.5', on: 'iPhone' },
  {
    id: 'BUD-2.6', wid: 'W2J-004', actor: 'marc', visible: 'the payment does not count twice',
    run: async (j) => {
      // needs first: the payment pair to the bill ← the bank read after the bill is paid (no step of this journey)
      await j.standIn('BUD-2.6:needs');
      // arrives by: menu › Budgets
      const p = await j.open('marc');
      await j.menu(p, 'Budgets');
      // sees: the line still shows €2,113.46
      const line = j.row(p, '6130 Transport');
      await expect(line).toContainText('€2,113.46');
      await j.visible('the payment does not count twice', async () => {
        // counted twice would be €2,113.46 + €1,633.46 = €3,746.92
        await expect(line).not.toContainText('€3,746.92');
        await expect(line).toContainText('€2,113.46');
      });
    },
  },
]);
