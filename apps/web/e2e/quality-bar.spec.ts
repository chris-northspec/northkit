import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signItemCode } from '@northkit/core';
import { E2E } from './global-setup';
import { authFile, makeItems, runTag, signIn } from './helpers';

// Standard 16's quality bar (section 17, "How to check it"), Industrial PR C. One screen of each
// type NorthKit has, at 1440, 1280, 1024, 768 and 360 px, light and dark, on the e2e database.
// Modelled on NorthCore's tour/s5-quality-bar.spec.ts by way of NorthFend's: its checks, our
// screens. A machine checks:
//   - exactly one page title, and at most one visible primary button: one focal point;
//   - no sideways page scroll;
//   - axe finds no WCAG 2.2 AA problem;
//   - every visible code (.code) is in the code face and every figure (.num) in tabular figures;
//   - the first Tab lands on a control that shows the focus ring (at 1280 light, once a screen).
// The rest of the bar (a layout for the task, one of each component, every state, the words) is
// the reviewer's. With QBAR_SHOTS=<set> it keeps four shots a screen type (1440 light, 1024 dark,
// 768 light, 360 dark) in docs/screens/quality-bar/<set>/ for that review.
//
// It runs in CI with the rest of the browser tests, once (in the desktop project): it sets its
// own widths and schemes. The scanner is checked at the widths it is made for (768 and 360).

const WIDTHS = [1440, 1280, 1024, 768, 360] as const;
const SCHEMES = ['light', 'dark'] as const;
const SHOOT = new Set(['1440-light', '1024-dark', '768-light', '360-dark']);
const SHOTS = process.env.QBAR_SHOTS;
const OUT = SHOTS
  ? isAbsolute(SHOTS)
    ? SHOTS
    : join(import.meta.dirname, '..', '..', '..', 'docs', 'screens', 'quality-bar', SHOTS)
  : null;
/** QBAR_ALL=1 adds every other page, for the release audit (S6-6): one run over the whole app. */
const ALL = process.env.QBAR_ALL === '1';

type Who = 'admin' | 'operative' | 'none';
interface Screen {
  type: string;
  /** A path, `link:<list>|<pattern>[|<suffix>]` for the first matching link on a list, or `portal`. */
  path: string;
  who: Who;
  /** The widths the surface is made for: the scanner is a phone or a tablet. */
  widths?: readonly number[];
  /** Something the screen must show before it is checked. */
  ready?: string;
}

const SCREENS: Screen[] = [
  { type: 'dashboard', path: '/', who: 'admin' },
  { type: 'work-list', path: '/items', who: 'admin' },
  { type: 'record', path: 'record', who: 'admin' },
  { type: 'who-has-what', path: '/who-has-what', who: 'admin' },
  { type: 'inspections', path: '/inspections', who: 'admin' },
  { type: 'inspection-form', path: 'inspection-record', who: 'admin' },
  { type: 'stocktake', path: '/stocktake', who: 'admin' },
  { type: 'settings', path: '/settings', who: 'admin' },
  { type: 'form', path: '/items/new', who: 'admin' },
  { type: 'floor-hub', path: '/move', who: 'operative', widths: [768, 360] },
  {
    type: 'scanner',
    path: '/move/out',
    who: 'operative',
    widths: [768, 360],
    ready: 'Or type the asset number',
  },
  { type: 'portal', path: 'portal', who: 'none' },
  { type: 'sign-in', path: '/login', who: 'none' },
];

/** The rest of the app, for the release audit. "link:<list>|<pattern>" opens the first match. */
const EVERY_OTHER_PAGE: Screen[] = [
  { type: 'kinds', path: '/kinds', who: 'admin' },
  { type: 'kind', path: 'link:/kinds|^/kinds/[0-9a-f-]{36}$', who: 'admin' },
  { type: 'kind-form', path: '/kinds/new', who: 'admin' },
  { type: 'item-edit', path: 'record-edit', who: 'admin' },
  { type: 'sites', path: '/sites', who: 'admin' },
  { type: 'site', path: 'link:/sites|^/sites/[0-9a-f-]{36}$', who: 'admin' },
  { type: 'site-form', path: '/sites/new', who: 'admin' },
  { type: 'locations', path: 'link:/sites|^/sites/[0-9a-f-]{36}$|/locations', who: 'admin' },
  { type: 'users', path: '/users', who: 'admin' },
  { type: 'user-form', path: '/users/new', who: 'admin' },
  { type: 'roles', path: '/roles', who: 'admin' },
  { type: 'role', path: 'link:/roles|^/roles/[0-9a-f-]{36}$', who: 'admin' },
  { type: 'role-form', path: '/roles/new', who: 'admin' },
  { type: 'audit', path: '/audit', who: 'admin' },
  { type: 'transfers', path: '/transfers', who: 'admin' },
  { type: 'my-kit', path: '/my-kit', who: 'admin' },
  { type: 'import', path: '/import', who: 'admin' },
  { type: 'account', path: '/account', who: 'admin' },
  { type: 'two-factor', path: '/account/two-factor', who: 'admin' },
  { type: 'sync', path: '/sync', who: 'admin' },
  { type: 'reporting-login', path: '/settings/reporting', who: 'admin' },
  { type: 'not-found', path: '/no-such-page', who: 'admin' },
  { type: 'check-in', path: '/move/in', who: 'operative', widths: [768, 360] },
  { type: 'missing', path: '/move/missing', who: 'operative', widths: [768, 360] },
];
if (ALL) SCREENS.push(...EVERY_OTHER_PAGE);

/** A fresh item of its own, so the record and the label page never depend on other tests. */
async function freshItem() {
  const [item] = await makeItems(1, `QB${runTag()}`);
  return item!;
}

async function resolvePath(path: string, page: Page): Promise<string> {
  if (path === 'record') return `/items/${(await freshItem()).id}`;
  if (path === 'record-edit') return `/items/${(await freshItem()).id}/edit`;
  if (path.startsWith('link:')) {
    const [list, pattern, suffix = ''] = path.slice(5).split('|') as [string, string, string?];
    await page.goto(list);
    await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true');
    const re = new RegExp(pattern);
    const hrefs = await page
      .locator('main a[href]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    const found = hrefs.find((h) => re.test(h));
    if (!found) throw new Error(`No link matching ${pattern} on ${list}`);
    return found + suffix;
  }
  if (path === 'inspection-record') return `/inspections/record?item=${(await freshItem()).id}`;
  if (path === 'portal') return `/i/${signItemCode((await freshItem()).id, 1)}`;
  return path;
}

async function pageFor(browser: Browser, who: Who, project: string): Promise<Page> {
  const context = await browser.newContext({
    storageState: who === 'admin' ? authFile(project) : { cookies: [], origins: [] },
    viewport: { width: 1280, height: 860 },
  });
  const page = await context.newPage();
  if (who === 'operative') {
    await signIn(page, E2E.operative);
    await expect(page).toHaveURL('/');
  }
  return page;
}

/** Codes not in the code face, and figures not in tabular figures, among what is visible. */
async function typeProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.fontFamily = 'var(--font-code)';
    document.body.append(probe);
    const codeFace = getComputedStyle(probe).fontFamily;
    probe.remove();
    const seen = (el: Element) => (el as HTMLElement).offsetParent !== null;
    const out: string[] = [];
    const codes = [...document.querySelectorAll('.code')].filter(seen);
    const wrongFace = codes.filter((el) => getComputedStyle(el).fontFamily !== codeFace);
    if (wrongFace.length)
      out.push(`${wrongFace.length} of ${codes.length} codes not in the code face`);
    const figures = [...document.querySelectorAll('.num')].filter(seen);
    const notTabular = figures.filter(
      (el) => !getComputedStyle(el).fontVariantNumeric.includes('tabular-nums'),
    );
    if (notTabular.length)
      out.push(`${notTabular.length} of ${figures.length} figures not in tabular figures`);
    return out;
  });
}

interface Result {
  type: string;
  path: string;
  checks: number;
  problems: string[];
}

test('every screen type meets the quality bar (standard 16, section 17)', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'It sets its own widths and schemes: run it once.');
  test.setTimeout(1_200_000);
  if (OUT) mkdirSync(OUT, { recursive: true });
  const pages = new Map<Who, Page>();
  const results: Result[] = [];

  for (const screen of SCREENS) {
    if (!pages.has(screen.who))
      pages.set(screen.who, await pageFor(browser, screen.who, info.project.name));
    const page = pages.get(screen.who)!;
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.emulateMedia({ colorScheme: 'light' });
    const path = await resolvePath(screen.path, page);
    const result: Result = { type: screen.type, path, checks: 0, problems: [] };
    const fail = (where: string, what: string) => result.problems.push(`${where}: ${what}`);

    for (const width of screen.widths ?? WIDTHS) {
      await page.setViewportSize({ width, height: width <= 400 ? 720 : 900 });
      for (const scheme of SCHEMES) {
        const where = `${width} ${scheme}`;
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        await page.waitForFunction(
          () => document.documentElement.dataset.hydrated === 'true',
          null,
          {
            timeout: 15_000,
          },
        );
        // The shell hydrates before a slow page streams in: wait for its loading skeleton to go.
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
        if (screen.ready) await expect(page.getByText(screen.ready)).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));

        const h1 = await page.getByRole('heading', { level: 1 }).count();
        if (h1 !== 1) fail(where, `${h1} page titles`);
        const primaries = await page
          .locator('.button-primary:visible, .scan-btn-primary:visible')
          .count();
        if (primaries > 1) fail(where, `${primaries} primary buttons`);
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (sideways > 1) fail(where, `scrolls sideways by ${sideways} px`);
        for (const p of await typeProblems(page)) fail(where, p);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        for (const v of violations)
          fail(
            where,
            `axe ${v.id} (${v.impact}) ${v.nodes
              .slice(0, 2)
              .map((n) => n.target.join(' '))
              .join(', ')}`,
          );
        result.checks += 5;

        if (width === (screen.widths ? screen.widths[0] : 1280) && scheme === 'light') {
          await page.keyboard.press('Tab');
          const ring = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            if (!el || el === document.body) return 'nothing focused';
            const s = getComputedStyle(el);
            const shows =
              (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) ||
              s.boxShadow !== 'none';
            return shows ? '' : `${el.tagName.toLowerCase()} focused with no ring`;
          });
          if (ring) fail(where, ring);
          result.checks += 1;
        }
        if (OUT && SHOOT.has(`${width}-${scheme}`))
          await page.screenshot({
            path: join(OUT, `${screen.type}-${width}${scheme === 'dark' ? '-dark' : ''}.jpg`),
            type: 'jpeg',
            quality: 70,
          });
      }
    }
    results.push(result);
  }
  for (const page of pages.values()) await page.context().close();

  writeFileSync(info.outputPath('quality-bar.json'), `${JSON.stringify(results, null, 2)}\n`);
  if (OUT) writeFileSync(join(OUT, 'quality-bar.json'), `${JSON.stringify(results, null, 2)}\n`);
  const problems = results.flatMap((r) => r.problems.map((p) => `${r.type} ${p}`));
  expect(problems, problems.join('\n')).toEqual([]);
});
