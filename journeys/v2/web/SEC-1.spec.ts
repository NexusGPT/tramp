// SEC-1: Marc invites Inès with a manager and a limited scope (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';

const INES = 'ines@groupe-aurore.example';

journey('SEC-1', 'Marc invites Inès with a manager and a limited scope', [
  {
    id: 'SEC-1.1', wid: 'W2J-041', actor: 'marc', visible: 'the invite drawer opens',
    run: async (j) => {
      // arrives by: menu › Settings › People
      const p = await j.open('marc');
      await j.menu(p, 'Settings', 'People');
      // sees: the people of the group
      await j.sees(p, /Camille/);
      // does: taps Invite
      await j.press(p, 'Invite');
      await j.visible('the invite drawer opens', async () => {
        await expect(p.getByRole('dialog').filter({ hasText: /invite/i }).first()).toBeVisible();
      });
    },
  },
  {
    id: 'SEC-1.2', wid: 'W2J-042', actor: 'marc', visible: 'Inès listed as invited',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the invite fields; does: types the invite and taps Send invite
      await j.fill(p, /email/i, INES);
      await j.fill(p, /name/i, 'Inès Lambert');
      await j.choose(p, /role/i, /^Employee$/i);
      await j.choose(p, /scope|entit|centre/i, /Centre Aurore/);
      await j.choose(p, /manager/i, /Camille/);
      await j.choose(p, /department/i, /Operations/);
      await j.choose(p, /location/i, /Aurore site/);
      await j.press(p, 'Send invite');
      await j.visible('Inès listed as invited', async () => {
        await expect(j.row(p, 'Inès Lambert')).toContainText(/invited/i);
      });
    },
  },
  {
    id: 'SEC-1.3', wid: 'W2J-043', actor: 'ines-lambert', visible: 'she is signed in',
    run: async (j) => {
      // arrives by: notice › the invite email of SEC-1.2 (Inès has no session yet)
      const p = await j.arriveByLink('ines-lambert', 'SEC-1.3', { signedIn: false });
      // sees: the sign-in; does: types her email; taps "Email me a code"; types the 6 digits
      await j.fill(p, /email/i, INES);
      await j.press(p, 'Email me a code');
      const code = j.code(INES);
      const boxes = p.getByRole('textbox').filter({ visible: true });
      await boxes.first().click();
      await p.keyboard.type(code);
      const go = p.getByRole('button', { name: /^(sign in|continue|verify)$/i });
      if ((await go.count()) > 0) await go.first().click();
      await j.visible('she is signed in', async () => {
        await expect(p.getByRole('navigation').first()).toBeVisible();
        await expect(p.getByRole('button', { name: /^Email me a code$/i })).toHaveCount(0);
      });
    },
  },
  {
    id: 'SEC-1.4', wid: 'W2J-044', actor: 'ines-lambert', visible: 'her own To do',
    run: async (j) => {
      const p = await j.page('ines-lambert', { signedIn: false });
      // sees: only her own items; no Group entry
      const nav = p.getByRole('navigation');
      await expect(nav.first(), 'positive control: the menu is on screen').toBeVisible();
      await expect(nav.getByRole('link', { name: /^\s*Group\s*$/i }).or(nav.getByRole('button', { name: /^\s*Group\s*$/i }))).toHaveCount(0);
      await j.visible('her own To do', async () => {
        await expect(p.getByRole('heading', { name: /to do/i }).first()).toBeVisible();
        await expect(p.getByText(/Lumen|Cobalt/), "no other centre's item").toHaveCount(0);
      });
    },
  },
]);
