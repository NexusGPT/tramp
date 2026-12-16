// EXT-1: A web receipt, captured from the extension (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('EXT-1', 'A web receipt, captured from the extension', [
  { id: 'EXT-1.1', on: 'extension' },
  { id: 'EXT-1.2', on: 'extension' },
  {
    id: 'EXT-1.3', wid: 'W2J-054', actor: 'camille', visible: 'the payment is closed',
    run: async (j) => {
      // arrives by: the matched payment, in a new tab the extension opens
      const p = await j.arriveByLink('camille', 'EXT-1.3');
      // sees: the four details checked
      await j.sees(p, /Bol\.com/, '€64.99', /4 of 4/);
      // does: taps Match and close, as in v1 J1
      await j.press(p, 'Match and close');
      await j.visible('the payment is closed', async () => {
        await expect(p.getByRole('button', { name: /^Match and close$/i })).toHaveCount(0);
        await expect(p.getByText(/closed|matched/i).first()).toBeVisible();
      });
    },
  },
  { id: 'EXT-1.4', on: 'extension' },
]);
