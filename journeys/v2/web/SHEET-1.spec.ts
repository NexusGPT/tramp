// SHEET-1: Marc builds a 13-week cash view of Aurore (docs/JOURNEYS.md, version 2).
import { journey, expect } from './lib/journey';
import type { Page } from '@playwright/test';

const QUESTION = 'why is spending up in October?';
const heading = (p: Page, name: RegExp) => p.getByRole('heading', { name }).first();

journey('SHEET-1', 'Marc builds a 13-week cash view of Aurore', [
  {
    id: 'SHEET-1.1', wid: 'W2J-048', actor: 'marc', visible: 'the template asks for data',
    run: async (j) => {
      // arrives by: menu › Sheets
      const p = await j.open('marc');
      await j.menu(p, 'Sheets');
      // sees: the Templates tab; does: taps "13-week cash flow"
      await expect(p.getByRole('tab', { name: /templates/i }).first()).toBeVisible();
      await p.getByRole('button', { name: /13-week cash flow/i }).or(p.getByRole('link', { name: /13-week cash flow/i }))
        .or(j.row(p, '13-week cash flow')).first().click();
      await j.visible('the template asks for data', async () => {
        await expect(heading(p, /link (tramp )?data/i).or(p.getByRole('dialog', { name: /link (tramp )?data/i })).first()).toBeVisible();
      });
    },
  },
  {
    id: 'SHEET-1.2', wid: 'W2J-049', actor: 'marc', visible: 'the workbook opens with its request box filled',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: movements and bills of Aurore, 17 Nov 2026 to 16 Feb 2027
      await j.sees(p, /movements/i, /bills/i, /Aurore/, '17 Nov 2026', '16 Feb 2027');
      // does: taps Add
      await j.press(p, 'Add');
      await j.visible('the workbook opens with its request box filled', async () => {
        const box = p.getByRole('textbox').filter({ visible: true }).first();
        await expect(box).toBeVisible();
        await expect(box).not.toHaveValue('');
      });
    },
  },
  {
    id: 'SHEET-1.3', wid: 'W2J-050', actor: 'marc', visible: 'the build starts',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the plan: tabs Weeks, Inflows, Outflows; the assumption "opening balance from the last movement"
      await j.sees(p, 'Weeks', 'Inflows', 'Outflows', 'opening balance from the last movement');
      // does: taps Build
      await j.press(p, 'Build');
      await j.visible('the build starts', async () => {
        await expect(p.getByRole('progressbar').or(p.getByText(/building|step \d+ of \d+/i)).first()).toBeVisible();
      });
    },
  },
  {
    id: 'SHEET-1.4', wid: 'W2J-051', actor: 'marc', visible: 'version 2',
    run: async (j) => {
      const p = await j.page('marc');
      // sees: the grid fills step by step; the Outflows tab shows Delvaux €1,633.46 in the week of 12 Dec
      await expect(p.getByRole('button', { name: /^Accept$/i }).first()).toBeEnabled({ timeout: 120_000 });
      await j.tab(p, 'Outflows');
      await j.sees(p, /Delvaux/, /1,633\.46/, /12 Dec/);
      // does: taps Accept
      await j.press(p, 'Accept');
      await j.visible('version 2', async () => {
        await expect(p.getByText(/version 2\b/i).first()).toBeVisible();
      });
    },
  },
  {
    id: 'SHEET-1.5', wid: 'W2J-052', actor: 'marc', visible: 'the movement opens',
    run: async (j) => {
      const p = await j.page('marc');
      // arrives by: Ask mode
      await p.getByRole('tab', { name: /^ask( mode)?$/i }).or(p.getByRole('button', { name: /^ask( mode)?$/i })).first().click();
      // does: types the question
      await j.type(p, QUESTION);
      await p.keyboard.press('Enter');
      // sees: the answer cites cells and names Garage Nordique €1,731.40 of 17 Oct
      await j.sees(p, /Garage Nordique/, '€1,731.40', '17 Oct');
      // does: taps the cited cell
      await p.getByRole('link', { name: /^[A-Z]{1,3}\d{1,4}$/ }).or(p.getByRole('button', { name: /^[A-Z]{1,3}\d{1,4}$/ })).first().click();
      await j.visible('the movement opens', async () => {
        await expect(p.getByText(/Garage Nordique/).first()).toBeVisible();
        await expect(p.getByText('€1,731.40').first()).toBeVisible();
      });
    },
  },
  {
    id: 'SHEET-1.6', wid: 'W2J-053', actor: 'marc', visible: 'the payment',
    run: async (j) => {
      const p = await j.page('marc');
      // arrives by: the cited cell, on version 1's Payment on the web
      // sees: the Garage Nordique payment, its invoice missing
      await j.visible('the payment', async () => {
        await expect(heading(p, /Garage Nordique/)).toBeVisible();
        await j.sees(p, '€1,731.40', /missing/i);
      });
    },
  },
]);
