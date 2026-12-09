import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// S2-0: every colour goes through the design tokens, so a new accent drops straight in and
// nothing assumes white text on the accent (the leading option is a light accent with dark
// text). The only file that may contain a colour literal is styles/tokens.css. Source files
// that can't read CSS variables are listed below with the reason.

const SRC = path.join(import.meta.dirname, '..', 'src');

/** Files that may hold a colour literal, and why. */
const ALLOWED: Record<string, string> = {
  'styles/tokens.css':
    'NorthKit’s own token layer: identity, the names its CSS uses, type and spacing',
  'styles/warm.css': 'standard 15 tokens, copied unchanged from northspec-standards',
  'styles/industrial.css': 'standard 16 tokens, copied unchanged from northspec-standards',
  'app/layout.tsx':
    'the browser theme-colour tag can’t read CSS variables; it is Ink, not the accent',
  'app/manifest.ts':
    'a web app manifest can’t read CSS variables; mirrors --colour-bg and --accent',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(css|ts|tsx|mjs)$/.test(name) ? [full] : [];
  });
}

// A hex colour: # then 3, 4, 6 or 8 hex digits, not part of a longer word or an anchor
// such as #add-heading.
const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;
const FUNCTIONAL = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g;

describe('colour tokens', () => {
  const all = files(SRC).map((f) => ({
    rel: path.relative(SRC, f).replaceAll('\\', '/'),
    text: readFileSync(f, 'utf8'),
  }));

  it('finds the source files it is meant to check', () => {
    expect(all.length).toBeGreaterThan(50);
    expect(all.some((f) => f.rel === 'styles/tokens.css')).toBe(true);
    expect(all.some((f) => f.rel === 'styles/app.css')).toBe(true);
  });

  it('has no hard-coded hex colour outside tokens.css', () => {
    const found = all
      .filter((f) => !(f.rel in ALLOWED))
      .flatMap((f) => [...f.text.matchAll(HEX)].map((m) => `${f.rel}: ${m[0]}`));
    expect(found).toEqual([]);
  });

  it('has no rgb(), hsl() or similar colour function outside tokens.css', () => {
    const found = all
      .filter((f) => !(f.rel in ALLOWED))
      .flatMap((f) => [...f.text.matchAll(FUNCTIONAL)].map((m) => `${f.rel}: ${m[0]}`));
    expect(found).toEqual([]);
  });

  it('lists only allowed exceptions that still exist', () => {
    for (const rel of Object.keys(ALLOWED))
      expect(
        all.some((f) => f.rel === rel),
        rel,
      ).toBe(true);
  });

  // Standard 16, section 3 (K39): the product accent is identity only. Hi-Vis Yellow may colour
  // the mark, the wordmark and the illustrations' tag, never a button, link, tab, focus ring
  // or status. The one interactive colour is teal, and anything on a teal fill is the
  // on-interactive colour, never a fixed white.
  it('uses the accent only for identity: the wordmark rules in the stylesheets', () => {
    const uses = all
      .filter((f) => f.rel.endsWith('.css') && !(f.rel in ALLOWED))
      .flatMap((f) =>
        [...f.text.matchAll(/([^{}]+)\{([^{}]*var\(--accent[^{}]*)\}/g)].map(
          ([, selector]) => `${f.rel}: ${selector!.trim().replace(/\s+/g, ' ')}`,
        ),
      );
    expect(
      uses.filter((u) => !/wordmark/.test(u)),
      'accent used outside the wordmark',
    ).toEqual([]);
  });

  it('puts text on an interactive fill through --colour-on-interactive, never a fixed white', () => {
    const rules = all
      .filter((f) => f.rel.endsWith('.css') && !(f.rel in ALLOWED))
      .flatMap((f) => [
        ...f.text.matchAll(
          /([^{}]+)\{([^{}]*background(?:-color)?:\s*var\(--interactive(?:-hover|-pressed)?\)[^{}]*)\}/g,
        ),
      ]);
    expect(rules.length).toBeGreaterThan(0);
    // A hover, active or focus variant may set only the fill and inherit the words' colour
    // from its base rule; every other rule, and any rule that names a colour, must use the
    // on-interactive token.
    const missing = rules
      .filter(([, selector, body]) => {
        const rest = body!.replace(/background(-color)?:[^;]*;/g, '');
        if (/color:\s*var\(--colour-on-interactive\)/.test(rest)) return false;
        // A ::before or ::after with no words (a tab's bar, a mark) carries no text at all.
        if (/::(before|after)/.test(selector!) && !/content:\s*['"][^'"]/.test(rest)) return false;
        const stateOnly =
          /:(hover|active|focus|focus-visible)/.test(selector!) && !/(^|;)\s*color:/.test(rest);
        return !stateOnly;
      })
      .map(([, selector]) => selector!.trim());
    expect(missing).toEqual([]);
    for (const f of all.filter((x) => x.rel.endsWith('.css') && !(x.rel in ALLOWED)))
      expect(f.text, f.rel).not.toMatch(/color:\s*(?:white|#fff)\b/i);
  });

  // House style v2 (standard 13, section 7): a hard-coded radius or shadow is a bug, as a
  // hard-coded colour is. Radii and shadows come from the tokens; the only literals allowed
  // are 0, a circle (50%), inherit, and the 3 px severity edge on an attention card.
  const styleFiles = all.filter((f) => f.rel.endsWith('.css') && !(f.rel in ALLOWED));

  it('has no hard-coded border radius outside tokens.css', () => {
    const bad = styleFiles.flatMap((f) =>
      [...f.text.matchAll(/border(?:-[a-z]+){0,2}-radius:\s*([^;]+);/g)]
        .filter(([, value]) => {
          const rest = value!
            .replace(/var\(--radius-(?:sm|md|lg|xl|pill)\)/g, '')
            .replace(/calc\([^)]*\)/g, '')
            .replace(/(?<![\w.])(?:0|50%|inherit|initial)(?![\w.])/g, '')
            .replace(/[\s/]/g, '');
          return rest !== '';
        })
        .map(([line]) => `${f.rel}: ${line.trim()}`),
    );
    expect(bad).toEqual([]);
  });

  it('has no hard-coded box shadow outside tokens.css', () => {
    const bad = styleFiles.flatMap((f) =>
      [...f.text.matchAll(/box-shadow:\s*([^;]+);/g)]
        .filter(([, value]) => {
          const rest = value!
            .replace(/var\(--(?:shadow-[a-z0-9]+|ring)\)/g, '')
            .replace(/inset (?:3px 0 0|0 3px 0) var\(--[a-z-]+\)/g, '')
            .replace(/\bnone\b/g, '')
            .replace(/[\s,]/g, '');
          return rest !== '';
        })
        .map(([line]) => `${f.rel}: ${line.replace(/\s+/g, ' ').trim()}`),
    );
    expect(bad).toEqual([]);
  });
});
