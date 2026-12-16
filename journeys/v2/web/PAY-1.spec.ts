// PAY-1: A purchase paid back (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('PAY-1', 'A purchase paid back', [
  { id: 'PAY-1.1', on: 'iPhone' },
  { id: 'PAY-1.2', on: 'iPhone' },
  { id: 'PAY-1.3', on: 'iPhone' },
  {
    id: 'PAY-1.4', wid: 'W2J-002', actor: 'marc', visible: 'the batch shows handed to the bank app',
    run: async (j) => {
      // arrives by: To do › the batch row (Home is the web app's first screen and holds To do)
      const p = await j.open('marc');
      await j.openRow(p, /batch/i);
      // sees: the batch of 17 Nov: Inès €46.80 to BE71…6769, text "Pay-back I Lambert pbt_aur1117"
      await j.sees(p, '17 Nov', '€46.80', /BE71.*6769/, 'Pay-back I Lambert pbt_aur1117');
      // does: taps Pay with your bank (the bank's own page is outside tramp: PAY-1.5)
      await j.press(p, 'Pay with your bank');
      await j.visible('the batch shows handed to the bank app', async () => {
        await expect(p.getByText(/handed to the bank app/i).first()).toBeVisible();
      });
    },
  },
  { id: 'PAY-1.5', on: 'the bank' },
  { id: 'PAY-1.6', on: 'iPhone' },
]);
