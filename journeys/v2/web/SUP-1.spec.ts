// SUP-1: Delvaux's new bank account becomes known (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('SUP-1', "Delvaux's new bank account becomes known", [
  { id: 'SUP-1.1', on: 'iPhone' },
  { id: 'SUP-1.2', on: 'iPhone' },
  { id: 'SUP-1.3', on: 'iPhone' },
  { id: 'SUP-1.4', on: 'the next bank read' },
  {
    id: 'SUP-1.5', wid: 'W2J-035', actor: 'marc', visible: 'both accounts known',
    run: async (j) => {
      // arrives by: the Delvaux Bill › the supplier's name
      const p = await j.open('marc');
      await j.menu(p, 'Bills');
      await j.openRow(p, /Delvaux/, '€1,633.46');
      await p.getByRole('link', { name: /Delvaux Transport/ }).first().click();
      // sees: Bank accounts tab: both accounts known, each with its first paid date
      await j.tab(p, 'Bank accounts');
      await j.visible('both accounts known', async () => {
        const accounts = j.rows(p, /BE\d{2}[\s\d]+/);
        await expect(accounts).toHaveCount(2);
        await expect(j.row(p, 'BE34 0019 9471 8821')).toContainText(/known/i);
        await expect(accounts.filter({ hasText: /known/i })).toHaveCount(2);
        for (const a of await accounts.all()) await expect(a, 'each with its first paid date').toContainText(/\d{1,2} \w{3}/);
      });
    },
  },
]);
