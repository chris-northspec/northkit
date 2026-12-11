import { NextResponse, type NextRequest } from 'next/server';
import { SITE_PARAM_HEADER } from '@/lib/server/site-param';

/**
 * Runs before every page (not Next's own files, the API or photos).
 *
 * 1. Passes `?site=<code>` on to the page as a request header, so the shell's site filter
 *    and the page agree on the site a drill-down link or bookmark names (B-2). Any copy of
 *    the header sent by the client is replaced. Whether the code is one of the user's
 *    sites is decided later, in siteSelection(); this only carries it.
 * 2. Sets the Content-Security-Policy with a nonce made for this request (S6-2, K65). Next
 *    reads the nonce from the request's own CSP header and puts it on every script it
 *    writes, so no script runs unless it carries this nonce or was loaded by one that did
 *    ('strict-dynamic'). Nothing inline runs without it; styles keep 'unsafe-inline' for
 *    the few style attributes the components set. The development server also needs
 *    'unsafe-eval' for its hot reload.
 * 3. Strict-Transport-Security when cookies are marked secure (the default): the install
 *    sits behind the customer's own HTTPS proxy (the admin guide says how), and the header
 *    tells browsers to keep using HTTPS for a year.
 * 4. With no session cookie, every page but sign-in, set-up and the label pages is a 307 to
 *    sign in (the page's own check still runs for anyone who has a cookie).
 */
/** Paths a visitor may open with no session: sign-in, first-run set-up and the label pages. */
const PUBLIC = /^\/(login|setup|i)(\/|$)/;

/**
 * Next 16.4's render-timing probe, `requestAnimationFrame(function(){$RT=performance.now()})`,
 * written with and without a trailing semicolon depending on the render path. Next gives it the
 * nonce like every other inline script; the hashes of its two exact texts are named as well, so
 * a render path that ever wrote it bare would still run nothing else inline. `security.spec.ts`
 * checks every inline script carries the nonce or matches a hash in the policy.
 */
const RENDER_TIMING_HASHES = [
  'sha256-sFeOzRu2mEqTObGAym1AVluQ26Gfx1dxJGv2PwpOdns=',
  'sha256-7mu4H06fwDCjmnxxr/xNHyuQC6pLTHr4M2E4jXw5WZs=',
];

export function proxy(request: NextRequest): NextResponse {
  // 4. Defence in depth for signed-out visitors (S6-2): a page's own session check decides,
  //    but with no session cookie at all there is nothing to check, so the answer is a plain
  //    307 to sign in before any page starts to stream.
  const { pathname } = request.nextUrl;
  if (!PUBLIC.test(pathname) && !pathname.includes('.') && !request.cookies.has('nk_session')) {
    const to = request.nextUrl.clone();
    to.pathname = '/login';
    to.search = '';
    return NextResponse.redirect(to, 307);
  }

  const headers = new Headers(request.headers);
  headers.delete(SITE_PARAM_HEADER);
  const site = request.nextUrl.searchParams.get('site');
  if (site && /^[A-Za-z0-9_-]{1,20}$/.test(site)) headers.set(SITE_PARAM_HEADER, site);

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV !== 'production';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${RENDER_TIMING_HASHES.map((h) => `'${h}'`).join(' ')} 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  if (process.env.NORTHKIT_COOKIE_SECURE !== 'false') {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000');
  }
  return response;
}

export const config = {
  // Pages only: not Next's own files, the API or photos.
  matcher: ['/((?!_next/|api/|photos/|favicon|manifest).*)'],
};
