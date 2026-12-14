/**
 * Group 01 — the two register lists (uat/approved/01-danh-sach). Expected values are those of the scenario text.
 */
const GROUP = 'Tạm đình chỉ – Đình chỉ';
const TITLES = { tdc: 'Sổ tạm đình chỉ', dc: 'Sổ đình chỉ' };

/** The menu as a person reads it: the lines of the sidebar. */
async function menuLines(page) {
  const text = await page.locator('aside, nav').first().innerText();
  return text.split('\n').map((l) => l.trim()).filter(Boolean);
}

const SCENARIOS = {
  'SDC-01-01': {
    run: async (s, ctx) => {
      const { ui } = ctx;
      const page = await ctx.page('cb1');
      await page.goto(`${ui.WEB}/dashboard`);
      const sidebar = page.locator('aside, nav').first();
      // The entries of the menu, by the words a person reads (the sidebar draws them as buttons, not links).
      const link = (name) => sidebar.getByText(name, { exact: true });
      const group = sidebar.getByText(GROUP, { exact: true });
      s.check('the menu has the group of the two registers', await ui.shows(group, 90000), await menuLines(page));
      // A group of the menu is closed until the person opens it.
      if (!(await link(TITLES.tdc).count())) await group.click();
      s.check('the group offers the two register entries', (await ui.shows(link(TITLES.tdc))) && (await ui.shows(link(TITLES.dc))), await menuLines(page));
      const lines = await menuLines(page);
      const at = lines.findIndex((l) => l === GROUP);
      const tdc = lines.indexOf(TITLES.tdc);
      const dc = lines.indexOf(TITLES.dc);
      // The line after the two entries is the next group of the menu, not a third entry.
      s.check(`"${GROUP}" holds exactly the two entries`, at >= 0 && tdc === at + 1 && dc === at + 2 && lines[at + 3] === 'Vụ việc', lines.slice(Math.max(0, at), at + 5));
      const cases = lines.indexOf('Quản lý vụ án');
      const between = lines.slice(cases + 1, at);
      // Directly below the cases: between the two group titles there are only the entries of the cases group itself.
      s.check('the group sits directly below the cases', cases >= 0 && at > cases && between.every((l) => /vụ án/i.test(l)), lines.slice(Math.max(0, cases), at + 1));
      for (const [register, title] of Object.entries(TITLES)) {
        await link(title).click();
        await ui.listReady(page);
        s.check(`"${title}" opens the list of that register`, new URL(page.url()).pathname === ui.PATHS[register] && (await ui.shows(page.getByRole('heading', { name: title, exact: true }))), page.url());
      }
      await page.goBack();
      await ui.listReady(page);
      s.check(
        'Back returns to the suspension register without an error',
        new URL(page.url()).pathname === ui.PATHS.tdc && (await ui.shows(page.getByRole('heading', { name: TITLES.tdc, exact: true }))) && (await page.getByRole('alert').count()) === 0,
        page.url(),
      );
    },
  },
};

module.exports = { SCENARIOS, NOT_RUNNABLE: {} };
