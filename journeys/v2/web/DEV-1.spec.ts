// DEV-1: A program reads Aurore's payments (docs/JOURNEYS.md, version 2). The web steps are DEV-1.1 to DEV-1.3;
// DEV-1.4 to DEV-1.6 are calls of Marc's program, outside the web app.
import { journey, expect } from './lib/journey';

const secretShown: string[] = [];

journey('DEV-1', "A program reads Aurore's payments", [
  {
    id: 'DEV-1.1', wid: 'W2J-045', actor: 'marc', visible: 'the Create app dialog opens',
    run: async (j) => {
      // arrives by: menu › Settings › Developer › Developer apps
      const p = await j.open('marc');
      await j.menu(p, 'Settings', 'Developer', 'Developer apps');
      // sees: the empty state; does: clicks Create app
      await expect(j.rows(p, 'Aurore month report'), 'no app yet').toHaveCount(0);
      await j.press(p, 'Create app');
      await j.visible('the Create app dialog opens', async () => {
        await expect(p.getByRole('dialog', { name: /create app/i }).or(p.getByRole('dialog').filter({ hasText: /create app/i })).first()).toBeVisible();
      });
    },
  },
  {
    id: 'DEV-1.2', wid: 'W2J-046', actor: 'marc', visible: 'the screen says his own app needs no second admin',
    run: async (j) => {
      const p = await j.page('marc');
      // does: types the name; ticks the terms; grant type client credentials; three scopes; reach organisation; clicks Create
      await j.fill(p, /name/i, 'Aurore month report');
      await j.tick(p, /terms/i);
      await j.choose(p, /grant/i, /client credentials/i);
      for (const s of ['movements:read', 'bills:read', 'webhooks:write']) await j.tick(p, new RegExp(s.replace(':', '\\s*:\\s*'), 'i'));
      await j.choose(p, /reach/i, /organi[sz]ation/i);
      await j.press(p, 'Create');
      await j.visible('the screen says his own app needs no second admin', async () => {
        await expect(p.getByText(/second admin/i).first()).toBeVisible();
      });
    },
  },
  {
    id: 'DEV-1.3', wid: 'W2J-047', actor: 'marc', visible: 'the app page shows `•••• 7Q2c`',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the client id and secret, once
      const dialog = p.getByRole('dialog').filter({ hasText: /secret/i }).first();
      await expect(dialog).toBeVisible();
      const text = (await dialog.innerText()).split(/\s+/).filter((w) => w.length >= 20);
      secretShown.splice(0, secretShown.length, ...text);
      // does: copies both; closes
      const copies = dialog.getByRole('button', { name: /copy/i });
      for (const c of await copies.all()) await c.click();
      await dialog.getByRole('button', { name: /^(close|done)$/i }).first().click();
      await j.visible('the app page shows `•••• 7Q2c`', async () => {
        const last4 = secretShown.length ? secretShown[secretShown.length - 1].slice(-4) : '7Q2c';
        await expect(p.getByText(`•••• ${last4}`).first()).toBeVisible();
        for (const w of secretShown) await expect(p.getByText(w), 'the secret is shown once only').toHaveCount(0);
      });
    },
  },
  { id: 'DEV-1.4', on: 'a program' },
  { id: 'DEV-1.5', on: 'a program' },
  { id: 'DEV-1.6', on: 'a program' },
]);
