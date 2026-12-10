import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signItemCode } from '@northkit/core';
import { E2E } from './global-setup';
import { authFile, makeItems, runTag, withDb } from './helpers';

// Sprint 5's quality bar run (S5-6), in the model of quality-bar.spec.ts: one screen of each type
// Sprint 5 adds or changes, at 1440, 1280, 1024, 768 and 360 px, light and dark, on the e2e
// database. A machine checks, on every screen at every size and scheme:
//   - exactly one page title, and at most one visible primary button per area (the Appearance
//     preview's component samples are read past: they are there to show every component);
//   - no sideways page scroll;
//   - axe finds no WCAG 2.2 AA problem, contrast included;
//   - nothing you can read is below 13 px (standard 16, the 9 Dec 2026 freshness revision);
//   - every visible code (.code) is in the code face and every figure (.num) in tabular figures;
//   - the first Tab lands on a control that shows the focus ring (once a screen).
// With S5_SHOTS=<set or absolute folder> it keeps shots of each screen for the reviewer: in
// docs/screens/<set>/ (quality-bar/sprint-5) or in the folder named.
//
// It runs once (in the desktop project): it sets its own widths and schemes.

const WIDTHS = [1440, 1280, 1024, 768, 360] as const;
const SCHEMES = ['light', 'dark'] as const;
const SHOOT = new Set(['1440-light', '1024-dark', '768-light', '360-light', '360-dark']);
const SHOTS = process.env.S5_SHOTS;
const OUT = SHOTS
  ? isAbsolute(SHOTS)
    ? SHOTS
    : join(import.meta.dirname, '..', '..', '..', 'docs', 'screens', SHOTS)
  : null;

type Who = 'admin' | 'none';
interface Screen {
  type: string;
  path: string;
  who: Who;
  /** Something the screen must show before it is checked. */
  ready?: string;
}

const SCREENS: Screen[] = [
  { type: 'dashboard', path: '/', who: 'admin', ready: 'Needs action now' },
  { type: 'person-view', path: 'person', who: 'admin' },
  { type: 'reports-index', path: '/reports', who: 'admin' },
  { type: 'report-results', path: '/reports/kit-register', who: 'admin', ready: 'server time' },
  { type: 'fault-reports', path: '/faults', who: 'admin' },
  { type: 'fault-record', path: 'fault', who: 'admin', ready: 'What was reported' },
  { type: 'fault-form', path: 'fault-form', who: 'admin' },
  { type: 'public-fault-form', path: 'portal', who: 'none', ready: 'Report a fault' },
  { type: 'appearance-preview', path: '/settings/appearance/preview', who: 'admin' },
  { type: 'exports', path: '/settings/exports', who: 'admin' },
  { type: 'notices', path: '/notices', who: 'admin' },
];

/** A fresh item of its own, so no screen depends on another test's data. */
async function freshItem() {
  const [item] = await makeItems(1, `Q5${runTag()}`);
  return item!;
}

/** A fault report from a scanned label against a fresh item, waiting for a decision. */
async function freshFault(): Promise<string> {
  const item = await freshItem();
  return withDb(async (pool) => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO faults.reports (site_id, item_id, source, problem, details, reporter_name, reporter_phone)
       SELECT site_id, id, 'public', 'damaged', 'The casing is cracked and the switch sticks.', 'A Passer-by', '07700 900000'
         FROM register.items WHERE id = $1 RETURNING id`,
      [item.id],
    );
    return rows[0]!.id;
  });
}

async function resolvePath(path: string): Promise<string> {
  if (path === 'person') {
    const id = await withDb(
      async (pool) =>
        (
          await pool.query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [
            E2E.operative,
          ])
        ).rows[0]!.id,
    );
    return `/users/${id}`;
  }
  if (path === 'fault') return `/faults/${await freshFault()}`;
  if (path === 'fault-form') return `/faults/new?item=${(await freshItem()).id}`;
  if (path === 'portal') return `/i/${signItemCode((await freshItem()).id, 1)}`;
  return path;
}

async function pageFor(browser: Browser, who: Who, project: string): Promise<Page> {
  const context = await browser.newContext({
    storageState: who === 'admin' ? authFile(project) : { cookies: [], origins: [] },
    viewport: { width: 1280, height: 860 },
  });
  return context.newPage();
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

/** Visible text below 13 px: standard 16 allows nothing smaller. */
async function smallText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Map<string, number>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const el = node.parentElement;
      if (!el || el.closest('script, style, noscript, [hidden], .visually-hidden, svg')) continue;
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 12.99) {
        const key = `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}`;
        out.set(key, Math.min(out.get(key) ?? 99, size));
      }
    }
    return [...out].map(([k, v]) => `${k} at ${v.toFixed(1)} px`);
  });
}

/** Visible primary buttons, read past the Appearance preview's component samples. */
async function primaries(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      [...document.querySelectorAll('.button-primary, .scan-btn-primary')].filter(
        (el) =>
          (el as HTMLElement).offsetParent !== null &&
          !el.closest('.preview-samples') &&
          !el.closest('[aria-hidden="true"]'),
      ).length,
  );
}

interface Result {
  type: string;
  path: string;
  checks: number;
  problems: string[];
}

test('every Sprint 5 screen type meets the quality bar (standard 16, section 17; S5-6)', async ({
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
    const path = await resolvePath(screen.path);
    const result: Result = { type: screen.type, path, checks: 0, problems: [] };
    const fail = (where: string, what: string) => result.problems.push(`${where}: ${what}`);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width <= 400 ? 720 : 900 });
      for (const scheme of SCHEMES) {
        const where = `${width} ${scheme}`;
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(path);
        if (screen.who === 'admin')
          await page.waitForFunction(
            () => document.documentElement.dataset.hydrated === 'true',
            null,
            { timeout: 15_000 },
          );
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
        if (screen.ready) await expect(page.getByText(screen.ready).first()).toBeVisible();
        await page.waitForFunction(() => document.title.length > 0, null, { timeout: 10_000 });
        await page.evaluate(() => window.scrollTo(0, 0));

        const h1 = await page.getByRole('heading', { level: 1 }).count();
        if (h1 !== 1) fail(where, `${h1} page titles`);
        const primary = await primaries(page);
        if (primary > 1) fail(where, `${primary} primary buttons`);
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (sideways > 1) fail(where, `scrolls sideways by ${sideways} px`);
        for (const p of await typeProblems(page)) fail(where, p);
        for (const p of await smallText(page)) fail(where, `text below 13 px: ${p}`);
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
        result.checks += 6;

        if (width === 1280 && scheme === 'light') {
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
            path: join(OUT, `${screen.type}-${width}${scheme === 'dark' ? '-dark' : ''}.png`),
            fullPage: width >= 768,
          });
      }
    }
    results.push(result);
  }
  for (const page of pages.values()) await page.context().close();

  writeFileSync(info.outputPath('s5-quality-bar.json'), `${JSON.stringify(results, null, 2)}\n`);
  if (OUT) writeFileSync(join(OUT, 's5-quality-bar.json'), `${JSON.stringify(results, null, 2)}\n`);
  const problems = results.flatMap((r) => r.problems.map((p) => `${r.type} ${p}`));
  expect(problems, problems.join('\n')).toEqual([]);
});
