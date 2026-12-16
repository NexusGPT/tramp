// CASH-2: Marc prepares a top-up and pays it in his bank (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('CASH-2', 'Marc prepares a top-up and pays it in his bank', [
  {
    id: 'CASH-2.1', wid: 'W2J-012', actor: 'marc', visible: 'the top-up ready to send',
    run: async (j) => {
      // arrives by: Cash forecast 4.1 › Prepare a top-up on the shortfall card
      const p = await j.open('marc');
      await j.menu(p, /^cash( forecast)?$/i);
      await j.press(p, 'Prepare a top-up');
      // sees: source Lumen 5530 proposed; Lumen's own week 2 after the move still above its floor; amount €6,012.91
      await j.sees(p, /Lumen/, '5530', '€6,012.91');
      // does: checks the proposal
      await j.visible('the top-up ready to send', async () => {
        await expect(p.getByRole('button', { name: /^Send for approval$/i }).first()).toBeEnabled();
      });
    },
  },
  {
    id: 'CASH-2.2', wid: 'W2J-013', actor: 'marc', visible: '"Waiting for approval by Camille" (he started it, so he cannot approve it)',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the transfer and its accounts
      await j.sees(p, /Lumen/, /Aurore/);
      // does: taps Send for approval
      await j.press(p, 'Send for approval');
      await j.visible('"Waiting for approval by Camille" (he started it, so he cannot approve it)', async () => {
        await expect(p.getByText('Waiting for approval by Camille').first()).toBeVisible();
        await expect(p.getByRole('button', { name: /^Approve$/i }), 'Marc has no Approve button on his own transfer').toHaveCount(0);
      });
    },
  },
  { id: 'CASH-2.3', on: 'iPhone' },
  {
    id: 'CASH-2.4', wid: 'W2J-014', actor: 'marc', visible: 'handed to the bank app',
    run: async (j) => {
      // arrives by: the same shortfall card, now holding Camille's approval (CASH-2.3 ran on her iPhone)
      const p = await j.page('marc');
      await p.reload();
      // sees: the approved transfer
      await j.sees(p, /approved/i);
      // does: taps Pay with your bank (the approval in Belfius is the bank's own page, outside tramp)
      await j.press(p, 'Pay with your bank');
      await j.visible('handed to the bank app', async () => {
        await expect(p.getByText(/handed to the bank app/i).first()).toBeVisible();
      });
    },
  },
  {
    id: 'CASH-2.5', wid: 'W2J-015', actor: 'marc', visible: 'the alert clears at the next forecast',
    run: async (j) => {
      // needs first: both movements ← the bank read after CASH-2.4, then the next forecast run
      await j.standIn('CASH-2.5:needs');
      // arrives by: notice › "seen on the bank"
      const p = await j.arriveByLink('marc', 'CASH-2.5');
      // sees: out on Lumen, in on Aurore, both "Own transfer"; the transfer "Seen on the bank"
      await expect(p.getByText('Own transfer')).toHaveCount(2);
      await j.sees(p, 'Seen on the bank', /Lumen/, /Aurore/);
      await j.visible('the alert clears at the next forecast', async () => {
        await j.menu(p, /^cash( forecast)?$/i);
        await expect(p.getByRole('heading').first(), 'positive control: the forecast screen is on').toBeVisible();
        await expect(p.getByRole('button', { name: /^Prepare a top-up$/i }), 'no shortfall card left').toHaveCount(0);
      });
    },
  },
]);
