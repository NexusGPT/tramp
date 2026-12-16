// AIC-4: Marc ties Anthropic's charge to the imported cost (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

journey('AIC-4', "Marc ties Anthropic's charge to the imported cost", [
  {
    id: 'AIC-4.1', wid: 'W2J-016', actor: 'marc', visible: 'the Anthropic row',
    run: async (j) => {
      // arrives by: menu › AI cost › the tab Provider charges
      const p = await j.open('marc');
      await j.menu(p, 'AI cost');
      await j.tab(p, 'Provider charges');
      // does: picks October
      await j.choose(p, /month/i, /October/);
      // sees: month October: Anthropic, imported $338.10; movement €312.40 on Centre Aurore
      await j.visible('the Anthropic row', async () => {
        const row = j.row(p, 'Anthropic');
        await expect(row).toContainText('$338.10');
        await expect(row).toContainText('€312.40');
        await expect(row).toContainText(/Aurore/);
      });
    },
  },
  {
    id: 'AIC-4.2', wid: 'W2J-017', actor: 'marc', visible: '"Matched"',
    run: async (j) => {
      const p = await j.page('marc');
      // arrives by: the Anthropic row
      await j.openRow(p, 'Anthropic', '$338.10');
      // sees: $338.10 at 0.9240 is €312.40: "Matched, difference €0.00"
      await j.sees(p, '0.9240', '€312.40', 'Matched, difference €0.00');
      // does: taps Confirm
      await j.press(p, 'Confirm');
      await j.visible('"Matched"', async () => {
        await expect(p.getByRole('button', { name: /^Confirm$/i }), 'the charge is no longer waiting for a confirm').toHaveCount(0);
        await expect(p.getByText(/^\s*Matched\s*$/).first()).toBeVisible();
      });
    },
  },
  {
    id: 'AIC-4.3', wid: 'W2J-018', actor: 'marc', visible: 'the two lines to review',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the proposed split of October's cost: 70 percent Support, 30 percent Reports
      await j.sees(p, /70\s*(%|percent)/i, 'Support', /30\s*(%|percent)/i, 'Reports');
      // does: taps Accept split
      await j.press(p, 'Accept split');
      await j.visible('the two lines to review', async () => {
        await expect(p.getByRole('button', { name: /^Accept split$/i })).toHaveCount(0);
        await expect(j.row(p, 'Support', /to review/i)).toBeVisible();
        await expect(j.row(p, 'Reports', /to review/i)).toBeVisible();
      });
    },
  },
]);
