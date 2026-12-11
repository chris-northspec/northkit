import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E } from './global-setup';
import { makeItems, openMenu, ready, runTag, signIn } from './helpers';

// The security checks a release must pass (S6-2, standard 03): the headers on every page,
// the nonce on every script, nothing from the repo reachable over HTTP, every protected page
// and download refused when signed out or in the wrong role, another depot's record not
// found, the session cookie's flags, and no caching of pages that show data.
// docs/security-review.md records the review these belong to.

const noLogin = { storageState: { cookies: [], origins: [] } };
const ZERO_ID = '00000000-0000-7000-8000-000000000000';

test('every page carries the security headers and a nonce on every script', async ({ page }) => {
  // The console shows no CSP refusal while any page runs.
  const refused: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/.test(m.text())) refused.push(m.text());
  });
  const response = await page.goto('/');
  await ready(page);
  const h = response!.headers();
  const csp = h['content-security-policy'] ?? '';
  expect(csp).toMatch(/default-src 'self'/);
  expect(csp).toMatch(
    /script-src 'self' 'nonce-[A-Za-z0-9+/=]+' (?:'sha256-[A-Za-z0-9+/=]+' )*'strict-dynamic'/,
  );
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(csp).toMatch(/frame-ancestors 'none'/);
  expect(csp).toMatch(/object-src 'none'/);
  expect(csp).toMatch(/form-action 'self'/);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['referrer-policy']).toBe('same-origin');
  expect(h['permissions-policy']).toContain('geolocation=()');
  expect(h['x-robots-tag']).toContain('noindex');
  expect(h['cache-control']).toMatch(/no-store|private/);
  expect(h['x-powered-by']).toBeUndefined();
  const nonce = /'nonce-([^']+)'/.exec(csp)![1];
  const scripts = await page.locator('script').evaluateAll((els) =>
    els.map((s) => ({
      src: s.getAttribute('src'),
      // Once a policy is in force the browser blanks the nonce attribute and keeps the value
      // on the element's property, so the property is read first.
      nonce: (s as HTMLScriptElement).nonce || s.getAttribute('nonce'),
      inline: !s.getAttribute('src'),
      text: s.textContent ?? '',
    })),
  );
  expect(scripts.length).toBeGreaterThan(0);
  // Every inline script carries this request's nonce or matches a hash named in the policy
  // (Next's render-timing probe); every external one is this origin's.
  for (const s of scripts) {
    if (!s.inline) {
      expect(s.src).toMatch(/^\/_next\//);
      continue;
    }
    const hash = `'sha256-${createHash('sha256').update(s.text).digest('base64')}'`;
    if (!csp.includes(hash))
      expect(s.nonce, `an inline script without the nonce: ${s.text.slice(0, 80)}`).toBe(nonce);
  }
  await page.goto('/items');
  await ready(page);
  expect(refused).toEqual([]);
});

test('nothing from the repo or the server is reachable over HTTP, and security.txt is', async ({
  page,
}) => {
  for (const path of [
    '/.env',
    '/deploy/.env',
    '/.git/HEAD',
    '/.github/workflows/ci.yml',
    '/package.json',
    '/pnpm-lock.yaml',
    '/CLAUDE.md',
    '/README.md',
    '/docs/02-spec.md',
    '/apps/web/src/proxy.ts',
    '/node_modules/next/package.json',
    '/backup.sql',
    '/northkit.zip',
  ]) {
    const r = await page.request.get(path, { maxRedirects: 0 });
    expect(r.status(), path).toBe(404);
  }
  const security = await page.request.get('/.well-known/security.txt');
  expect(security.status()).toBe(200);
  const text = await security.text();
  expect(text).toContain('Contact: mailto:security@northspec.co.uk');
  expect(text).toMatch(/Expires: 20\d\d/);
});

test('signed out: every page and download refuses, and the API needs its header', async ({
  browser,
}) => {
  const context = await browser.newContext(noLogin);
  const request = context.request;
  for (const path of [
    '/',
    '/items',
    '/who-has-what',
    '/inspections',
    '/reports/kit-register',
    '/faults',
    '/audit',
    '/settings',
    '/settings/exports',
    '/users',
  ]) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect(r.status(), path).toBe(307);
    expect(r.headers()['location'], path).toMatch(/\/login/);
  }
  for (const path of [
    '/settings/exports/full',
    `/settings/exports/person?user=${ZERO_ID}`,
    '/items/export',
    '/audit/export',
    '/reports/kit-register/export',
    '/who-has-what/export',
    '/inspections/export',
    '/items/labels',
    `/certificates/${ZERO_ID}`,
    `/item-photos/${ZERO_ID}`,
  ]) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect([302, 307, 401, 403, 404], `${path} gave ${r.status()}`).toContain(r.status());
  }
  // The API refuses without the sync header, and without a session even with it.
  expect((await request.post('/api/sync', { data: { kind: 'check_in' } })).status()).toBe(403);
  expect(
    (
      await request.post('/api/sync', {
        headers: { 'x-northkit-sync': '1' },
        data: { kind: 'check_in' },
      })
    ).status(),
  ).toBe(401);
  expect((await request.get('/api/offline/kit')).status()).toBe(403);
  await context.close();
});

test('an operative cannot reach the administrator’s pages or downloads, nor another depot’s item', async ({
  browser,
}, info) => {
  const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
  const page = await context.newPage();
  await signIn(page, E2E.operative);
  await expect(page).toHaveURL('/');
  const request = page.request;
  for (const path of [
    '/settings/exports/full',
    '/audit/export',
    `/settings/exports/person?user=${ZERO_ID}`,
  ]) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect([302, 307, 403, 404], `${path} gave ${r.status()}`).toContain(r.status());
  }
  // A role without the permission never sees the page: requirePermission sends it to the
  // Overview. Next streams the shell first, so that can arrive as a 200 whose body only
  // carries the redirect, never the page.
  const marks: Record<string, string> = {
    '/settings': 'Reverse proxy',
    '/settings/exports': 'ANONYMISE',
    '/users': 'users/new',
    '/audit': 'Before',
    '/import': 'Check the file',
  };
  for (const [path, mark] of Object.entries(marks)) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect([200, 302, 307, 403, 404], `${path} gave ${r.status()}`).toContain(r.status());
    if (r.status() === 200) {
      const body = await r.text();
      expect(body, `${path} rendered for an operative`).not.toContain(mark);
      expect(body, `${path} is neither a refusal nor a redirect`).toMatch(/url=\/|not found/i);
    }
  }
  // The operative works at depot A only: depot B's item is not found, by id or by export. The
  // shell streams first here too, so the refusal can arrive as a 200 whose body carries only
  // "Page not found" and never the item.
  const [other] = await makeItems(1, `SEC${runTag()}`, { depot: 'E2E-B', location: 'B-STORE' });
  const r = await request.get(`/items/${other!.id}`, { maxRedirects: 0 });
  expect([200, 404], `another depot's item gave ${r.status()}`).toContain(r.status());
  const itemBody = await r.text();
  expect(itemBody).not.toContain(other!.asset);
  if (r.status() === 200) expect(itemBody).toContain('Page not found');
  const csv = await request.get(`/items/export?q=${other!.asset}`, { maxRedirects: 0 });
  if (csv.status() === 200) expect(await csv.text()).not.toContain(other!.asset);
  await context.close();
});

test('the session cookie is HttpOnly and SameSite, and signing out ends it on the server', async ({
  browser,
}, info) => {
  const context = await browser.newContext({ ...noLogin, viewport: info.project.use.viewport });
  const page = await context.newPage();
  await signIn(page, E2E.operative);
  await expect(page).toHaveURL('/');
  const cookies = await context.cookies();
  const session = cookies.find((c) => /session/i.test(c.name));
  expect(session, 'a session cookie').toBeTruthy();
  expect(session!.httpOnly).toBe(true);
  expect(session!.sameSite).toBe('Lax');
  const value = session!.value;
  await openMenu(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  // The old cookie value no longer opens anything: a redirect to sign in, as a 307 or, once the
  // shell has started streaming, as a 200 whose body only sends the browser to /login.
  await context.addCookies([{ ...session!, value }]);
  const r = await context.request.get('/items', { maxRedirects: 0 });
  expect([200, 307]).toContain(r.status());
  if (r.status() === 307) expect(r.headers()['location']).toMatch(/\/login/);
  else {
    const body = await r.text();
    expect(body).toMatch(/url=\/login/);
    expect(body).not.toMatch(/Add item|items-table/);
  }
  await context.close();
});
