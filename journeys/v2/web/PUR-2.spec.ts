// PUR-2: Julie records the gloves and the bill matches (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('PUR-2', 'Julie records the gloves and the bill matches', [
  { id: 'PUR-2.1', on: 'iPhone' },
  { id: 'PUR-2.2', on: 'iPhone' },
  {
    id: 'PUR-2.3', wid: 'W2J-036', actor: 'julie', visible: 'no warning; Approve shows',
    run: async (j) => {
      // arrives by: To do › the Hygiena Pro bill row
      const p = await j.open('julie');
      await j.openRow(p, /Hygiena Pro/);
      // sees: "Matched to LUM-PO-0007: PO number on the bill"; billed 40, ordered 40, received 40; no warning
      const po = j.area(p, /purchase order/i);
      await j.sees(po, 'Matched to LUM-PO-0007: PO number on the bill');
      await j.sees(po, /billed\D*40/i, /ordered\D*40/i, /received\D*40/i);
      await j.visible('no warning; Approve shows', async () => {
        await expect(po.getByText(/difference|warning/i), 'no difference or warning in the purchase order block').toHaveCount(0);
        await expect(po.getByRole('alert')).toHaveCount(0);
        await expect(p.getByRole('button', { name: /^Approve$/i }).first()).toBeVisible();
      });
    },
  },
  {
    id: 'PUR-2.4', wid: 'W2J-037', actor: 'julie', visible: 'the bill goes on as in v1 J3',
    run: async (j) => {
      const p = await j.page('julie');
      // sees: the matched bill; does: taps Approve
      await j.press(p, 'Approve');
      await j.visible('the bill goes on as in v1 J3', async () => {
        await expect(p.getByRole('button', { name: /^Approve$/i })).toHaveCount(0);
        await j.sees(p, /approved/i);
      });
    },
  },
]);
