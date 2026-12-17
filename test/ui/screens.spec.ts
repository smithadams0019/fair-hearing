import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

type Action = { click: string } | { tab: string } | { expand: string };
const screens: [string, string, Action[]][] = [
  ['panel-held', '?screen=panel&fixture=held', []],
  ['panel-held-record', '?screen=panel&fixture=held', [{ click: 'Record the right of appeal' }]],
  ['panel-held-why', '?screen=panel&fixture=held', [{ click: 'Why?' }]],
  ['panel-appeal', '?screen=panel&fixture=appeal', []],
  ['panel-ontrack', '?screen=panel&fixture=due', []],
  ['panel-record-meeting', '?screen=panel&fixture=due', [{ click: 'Record the meeting' }]],
  ['panel-new', '?screen=panel&fixture=none', []],
  ['panel-error', '?screen=panel&fixture=error', []],
  ['portal-due', '?screen=portal&fixture=due', []],
  ['portal-companion', '?screen=portal&fixture=due', [{ click: "My companion can't make that date" }]],
  ['portal-acknowledged', '?screen=portal&fixture=due', [{ click: "I've received the invitation" }]],
  ['glance-held', '?screen=glance&fixture=held', []],
  ['glance-ontrack', '?screen=glance&fixture=due', []],
  ['home-cases', '?screen=casebook', []],
  ['home-empty', '?screen=casebook&cases=none', []],
  ['home-tribunal', '?screen=casebook', [{ tab: 'Learn from tribunal cases' }]],
  ['settings-defaults', '?screen=rulebook', [{ tab: 'Defaults' }]],
  ['settings-checks', '?screen=rulebook', [{ tab: "What's checked" }]],
  ['settings-draft', '?screen=rulebook', [{ tab: 'Draft 2026 Code' }]],
  ['settings-draft-diff', '?screen=rulebook', [{ tab: 'Draft 2026 Code' }, { expand: 'Wording changed' }]],
  ['settings-record', '?screen=rulebook', [{ tab: 'The record' }]],
  ['automation', '?screen=automation', []],
];
const widths = Number(process.env.FH_ALL_WIDTHS) ? [280, 375, 480, 768, 900, 1280, 1440] : [375, 768, 1440];
const shoot = Boolean(process.env.FH_SHOTS);

async function act(page: Page, actions: Action[]) {
  for (const a of actions) {
    if ('click' in a) await page.getByRole('button', { name: a.click, exact: true }).first().click();
    else if ('tab' in a) await page.getByRole('tab', { name: a.tab }).click();
    else await page.locator('button[aria-expanded]', { hasText: a.expand }).first().click();
    await page.waitForTimeout(300);
  }
}

for (const [name, query, actions] of screens) {
  for (const theme of ['light', 'dark']) {
    for (const width of widths) {
      test(`${name} ${theme} ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${query}&theme=${theme}`);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(250);
        await act(page, actions);
        await expect(page.locator('#root > *').first()).toBeVisible();
        expect((await page.locator('#root').innerText()).trim().length).toBeGreaterThan(20);
        const axe = await new AxeBuilder({ page }).analyze();
        const serious = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(1);
        if (shoot) await page.screenshot({ path: `test-results/shots/${name}-${theme}-${width}.png`, fullPage: true });
      });
    }
  }
}
