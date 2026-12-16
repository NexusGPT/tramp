// INV-2: Money in is tied to invoices (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('INV-2', 'Money in is tied to invoices', [
  { id: 'INV-2.1', on: 'the bank read of 17 Nov' },
  { id: 'INV-2.2', on: 'iPhone' },
  { id: 'INV-2.3', on: 'iPhone' },
  {
    id: 'INV-2.4', wid: 'W2J-038', actor: 'marc', visible: 'both states',
    run: async (j) => {
      // arrives by: menu › Invoices
      const p = await j.open('marc');
      await j.menu(p, 'Invoices');
      // sees: AUR-2026-0038 Paid, reason "structured reference and amount"; AUR-2026-0031 Overdue, €1,210.00 left
      await j.visible('both states', async () => {
        const paid = j.row(p, 'AUR-2026-0038');
        await expect(paid).toContainText(/Paid/);
        await expect(paid).toContainText('structured reference and amount');
        const overdue = j.row(p, 'AUR-2026-0031');
        await expect(overdue).toContainText(/Overdue/);
        await expect(overdue).toContainText('€1,210.00');
      });
    },
  },
]);
