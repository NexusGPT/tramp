// ACC-3: Camille splits the Garage Nordique payment, Marc corrects the AI (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

const NOTE = 'Garage Nordique is always vehicle maintenance';

journey('ACC-3', 'Camille splits the Garage Nordique payment, Marc corrects the AI', [
  { id: 'ACC-3.1', on: 'iPhone' },
  { id: 'ACC-3.2', on: 'iPhone' },
  {
    id: 'ACC-3.3', wid: 'W2J-019', actor: 'marc', visible: 'the line shows 6120, set by him',
    run: async (j) => {
      // arrives by: menu › Accounting
      const p = await j.open('marc');
      await j.menu(p, 'Accounting');
      // sees: Lumen's line shows 6150 from the AI
      const line = j.row(p, 'Garage Nordique', /Lumen/);
      await expect(line).toContainText('6150');
      // does: picks 6120; types the note (in the coding panel beside the row)
      await line.click();
      await j.choose(p, /account/i, /6120/);
      await j.fill(p, /note|reason|why/i, NOTE);
      const save = p.getByRole('button', { name: /^Save$/i });
      if ((await save.count()) > 0) await save.first().click();
      await j.visible('the line shows 6120, set by him', async () => {
        await expect(line).toContainText('6120');
        await expect(line).toContainText(/Marc/);
        await expect(line).not.toContainText('6150');
      });
    },
  },
  {
    id: 'ACC-3.4', wid: 'W2J-020', actor: 'marc', visible: '6120 with the note',
    run: async (j) => {
      // arrives by: refresh of the review list
      const p = await j.page('marc');
      await p.reload();
      // sees: the other unsynced Garage Nordique line now shows 6120 from the AI, with his note as reason
      await j.visible('6120 with the note', async () => {
        const other = j.rows(p, 'Garage Nordique', '6120', NOTE).filter({ hasNotText: /Lumen/ }).first();
        await expect(other).toBeVisible();
      });
    },
  },
]);
