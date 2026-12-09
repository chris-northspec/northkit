// `pnpm check:tokens` (standard 16, section 17 "Tokens only"; Industrial PR B, copied from
// NorthFend): fails on a colour or a font size written into the web app outside the token
// files, so every screen keeps to the tokens and a change to one changes them all. Checks
// every .css, .ts, .tsx and .mjs file under apps/web/src for:
//   - hex colours (#f2c200) and colour functions (rgb, rgba, hsl, hsla, hwb, lab, lch, oklab, oklch)
//   - font sizes in px, rem, em or pt: `font-size: 14px` in CSS, `fontSize: 14` or
//     `fontSize: '0.9rem'` in a component
// A size or colour belongs in tokens.css as a named token (--text-sm, --copper); use the
// token. Files that can't read CSS variables are listed below with the reason. Run in CI.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const src = path.join(root, 'apps', 'web', 'src');

/** Files that may hold a colour literal, and why. */
const ALLOWED = {
  'styles/tokens.css': 'the one place NorthKit’s own colours and sizes are defined',
  'styles/warm.css': 'standard 15 tokens, copied unchanged from northspec-standards',
  'styles/industrial.css': 'standard 16 tokens, copied unchanged from northspec-standards',
  'app/layout.tsx':
    'the browser theme-colour tag can’t read CSS variables; it is charcoal, not the accent',
  'app/manifest.ts':
    'a web app manifest can’t read CSS variables; mirrors the page and sidebar colours',
};

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(css|ts|tsx|mjs)$/.test(name) ? [full] : [];
  });
}

// A hex colour: # then 3, 4, 6 or 8 hex digits, not part of a longer word or an anchor
// such as #add-heading or an HTML entity such as &#8217;.
const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;
const FUNCTIONAL = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g;
const CSS_FONT_SIZE = /font-size\s*:\s*([^;}]*)/g;
const JSX_FONT_SIZE = /fontSize\s*[:=]\s*\{?\s*(['"`]?[^,}\n]*)/g;
const LITERAL_SIZE = /(?<![\w-])\d*\.?\d+(?:px|rem|em|pt)\b|^\s*['"`]?\d+(?:\.\d+)?['"`]?\s*$/;

const problems = [];
for (const file of files(src)) {
  const rel = path.relative(src, file).replaceAll('\\', '/');
  const text = readFileSync(file, 'utf8');
  const lineOf = (index) => text.slice(0, index).split('\n').length;
  const report = (index, what) => problems.push(`apps/web/src/${rel}:${lineOf(index)}  ${what}`);
  if (!(rel in ALLOWED)) {
    for (const m of text.matchAll(HEX)) report(m.index, `hex colour ${m[0]}: use a colour token`);
    for (const m of text.matchAll(FUNCTIONAL))
      report(m.index, `colour function ${m[0]}…): use a colour token`);
  }
  if (['styles/tokens.css', 'styles/warm.css', 'styles/industrial.css'].includes(rel)) continue;
  const sizes = rel.endsWith('.css') ? CSS_FONT_SIZE : JSX_FONT_SIZE;
  for (const m of text.matchAll(sizes))
    if (LITERAL_SIZE.test(m[1]))
      report(m.index, `font size "${m[1].trim()}": use a --text-* (or other) size token`);
}

for (const rel of Object.keys(ALLOWED))
  if (!statSync(path.join(src, rel), { throwIfNoEntry: false }))
    problems.push(`scripts/check-tokens.mjs lists ${rel} as an exception, but it is gone`);

if (problems.length) {
  process.stderr.write(
    `check:tokens: ${problems.length} value(s) outside the tokens:\n${problems.map((p) => `  ${p}`).join('\n')}\n`,
  );
  process.exit(1);
}
process.stdout.write('check:tokens: every colour and font size comes from the token files\n');
