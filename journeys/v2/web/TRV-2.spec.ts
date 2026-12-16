// TRV-2: A booking email builds the trip and the check flags the hotel (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('TRV-2', 'A booking email builds the trip and the check flags the hotel', [
  { id: 'TRV-2.1', on: 'the hourly mail read' },
  { id: 'TRV-2.2', on: 'the policy check run' },
  { id: 'TRV-2.3', on: 'the bank read of 24 Nov' },
  {
    id: 'TRV-2.4', wid: 'W2J-003', actor: 'camille', visible: 'the trip shows the overrule or the repayment',
    run: async (j) => {
      // arrives by: notice › sent at TRV-2.2
      const p = await j.arriveByLink('camille', 'TRV-2.4');
      // sees: the verdict "hotel €198.00 a night, cap €180.00"
      await j.sees(p, 'hotel €198.00 a night, cap €180.00');
      // does: overrules with "training venue hotel" (the first of the two choices of the cell)
      await j.press(p, /^overrule/i);
      await j.type(p, 'training venue hotel');
      await j.press(p, /^(overrule|save|confirm)$/i);
      await j.visible('the trip shows the overrule or the repayment', async () => {
        await expect(p.getByRole('dialog').filter({ visible: true }), 'the overrule form is closed').toHaveCount(0);
        await expect(p.getByText('training venue hotel').first()).toBeVisible();
        await expect(p.getByText(/overrul/i).first()).toBeVisible();
      });
    },
  },
]);
