import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { getAppearance, PRODUCT_NAME } from '@northkit/core';
import { Hydrated } from '@/components/hydrated';
import { db } from '@/lib/server/db';
import { currentSession } from '@/lib/server/session';
// Figtree and Space Grotesk, self-hosted: the font files are built into the app and served from
// this server, never fetched from a font service (OFL-1.1, font files only; see LICENCES).
// Figtree for everything you read, headings included (standard 16, freshness revision, K39).
import '@fontsource/figtree/400.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
// Space Grotesk for the wordmark and big figures.
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
// NorthKit's own layer, then the suite's standard 15 and standard 16 token files, which are
// copied unchanged from northspec-standards and win (K39); then the stylesheets.
import '../styles/tokens.css';
import '../styles/warm.css';
import '../styles/industrial.css';
import '../styles/app.css';
import '../styles/v2.css';
import '../styles/components.css';

export const metadata: Metadata = {
  title: { default: PRODUCT_NAME, template: `%s · ${PRODUCT_NAME}` },
  applicationName: PRODUCT_NAME,
  // Staff-only system on the customer's own server: never indexed.
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
  // The charcoal of the sidebar and the phone's top bar edge (standard 16; K39).
  themeColor: '#252D32',
  // Lets the fixed Report a problem button sit clear of the iOS home bar.
  viewportFit: 'cover',
};

/**
 * The saved appearance (S5-0b, K56) is applied here as attributes on <html>, the same ones the
 * preview sets when trying a look, so a person's choice is in place before the first paint
 * after sign-in. Nobody signed in, or no choice saved: the browser's own setting applies.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await currentSession().catch(() => null);
  const appearance = session ? await getAppearance(db(), session.actor).catch(() => null) : null;
  return (
    <html
      lang="en-GB"
      data-theme={appearance && appearance.theme !== 'system' ? appearance.theme : undefined}
      data-density={
        appearance && appearance.density !== 'comfortable' ? appearance.density : undefined
      }
    >
      <body>
        {children}
        <Hydrated />
      </body>
    </html>
  );
}
