import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The token contrast checks (WCAG 2.2 AA), run in CI so a change to any token file can't
// ship a pair that fails. It reads the three token files in their load order (tokens.css,
// warm.css, industrial.css: standard 16 "Industrial", K39), resolves var() and
// color-mix(), and checks every pair the standard's section 4 table names, plus NorthKit's
// own: the status pairs, the chart series and the identity colour (Hi-Vis Yellow on the
// wordmark only, with Ink on it, never white). The studio's own script
// (northspec-standards scripts/contrast-check.js) measures the same files and is run by hand.

const styles = path.join(import.meta.dirname, '..', 'src', 'styles');
const FILES = ['tokens.css', 'warm.css', 'industrial.css'];

function declarations(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

/** Every `:root` block's declarations, and every dark-mode block's, across the files in load order. */
function read(): { light: Record<string, string>; dark: Record<string, string> } {
  const light: Record<string, string> = {};
  const darkOnly: Record<string, string> = {};
  for (const file of FILES) {
    const css = readFileSync(path.join(styles, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const darkStart = css.search(/@media\s*\(prefers-color-scheme:\s*dark\)/);
    const lightPart = darkStart >= 0 ? css.slice(0, darkStart) : css;
    const darkPart = darkStart >= 0 ? css.slice(darkStart) : '';
    for (const m of lightPart.matchAll(/:root\s*\{([\s\S]*?)\n\s*\}/g))
      Object.assign(light, declarations(m[1]!));
    for (const m of darkPart.matchAll(/:root[^{]*\{([\s\S]*?)\n\s*\}/g))
      Object.assign(darkOnly, declarations(m[1]!));
  }
  return { light, dark: { ...light, ...darkOnly } };
}

const { light, dark } = read();

type Rgb = [number, number, number];

function colour(value: string, vars: Record<string, string>, depth = 0): Rgb {
  if (depth > 24) throw new Error(`var loop: ${value}`);
  const v = value.trim();
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) {
    const next = vars[ref[1]!];
    if (next === undefined) throw new Error(`no token ${ref[1]}`);
    return colour(next, vars, depth + 1);
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join('') : hex[1]!;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  if (v === 'black') return [0, 0, 0];
  if (v === 'white') return [255, 255, 255];
  if (v === 'transparent') return [255, 255, 255];
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*[\d.]+%?)?\s*\)$/.exec(v);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const mix = /^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*(.+)\)$/.exec(v);
  if (mix) {
    const a = colour(mix[1]!, vars, depth + 1);
    const b = colour(mix[3]!, vars, depth + 1);
    const p = Number(mix[2]) / 100;
    return a.map((x, i) => Math.round(x * p + b[i]! * (1 - p))) as Rgb;
  }
  throw new Error(`can't read colour: ${value}`);
}

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
function ratio(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const check = (theme: Record<string, string>, fg: string, bg: string) =>
  ratio(colour(fg, theme), colour(bg, theme));

const THEMES = [
  ['light', light],
  ['dark', dark],
] as const;

describe('the token files', () => {
  it('load in order: tokens, then warm, then industrial, which wins', () => {
    expect(light['--interactive']).toBe('var(--ind-teal)');
    expect(light['--colour-bg']).toBe('var(--ind-offwhite)');
    expect(light['--accent']).toBe('#f2c200');
  });
});

for (const [name, theme] of THEMES) {
  describe(`standard 16, section 4 (${name})`, () => {
    it('keeps text and secondary text readable on every surface', () => {
      for (const bg of [
        '--colour-bg',
        '--colour-card',
        '--colour-surface',
        '--surface-sunken',
        '--row-alt',
        '--row-hover',
      ])
        for (const fg of ['--colour-text', '--colour-text-muted', '--text-muted'])
          expect(check(theme, `var(${fg})`, `var(${bg})`), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
            4.5,
          );
      expect(
        check(theme, 'var(--text-secondary-on-white)', 'var(--colour-card)'),
      ).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps teal as text on off-white, grey and its own tint, and white on the teal fills', () => {
      for (const bg of [
        '--colour-bg',
        '--colour-card',
        '--colour-surface',
        '--interactive-weak',
        '--filter-bg',
      ])
        expect(
          check(theme, 'var(--interactive-text)', `var(${bg})`),
          `teal text on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      for (const fill of [
        '--interactive',
        '--interactive-hover',
        '--interactive-pressed',
        '--filter-current-bg',
        '--nav-current-bg',
      ])
        expect(
          check(
            theme,
            fill === '--filter-current-bg'
              ? 'var(--filter-current-text)'
              : fill === '--nav-current-bg'
                ? 'var(--nav-current-text)'
                : 'var(--colour-on-interactive)',
            `var(${fill})`,
          ),
          `label on ${fill}`,
        ).toBeGreaterThanOrEqual(4.5);
      // The tab bar, the focus edge and the current nav bar: 3:1 as marks.
      for (const bg of ['--colour-bg', '--colour-card', '--colour-surface'])
        expect(
          check(theme, 'var(--interactive)', `var(${bg})`),
          `teal mark on ${bg}`,
        ).toBeGreaterThanOrEqual(3);
      expect(
        check(theme, 'var(--interactive-on-dark)', 'var(--sidebar-bg)'),
      ).toBeGreaterThanOrEqual(3);
    });

    it('reads the filter pills, the highlight panel and the sidebar', () => {
      expect(check(theme, 'var(--filter-text)', 'var(--filter-bg)')).toBeGreaterThanOrEqual(4.5);
      expect(check(theme, 'var(--filter-text)', 'var(--filter-bg-hover)')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(check(theme, 'var(--highlight-title)', 'var(--highlight-bg)')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(check(theme, 'var(--colour-text)', 'var(--highlight-bg)')).toBeGreaterThanOrEqual(4.5);
      expect(check(theme, 'var(--sidebar-text)', 'var(--sidebar-bg)')).toBeGreaterThanOrEqual(4.5);
      expect(check(theme, 'var(--sidebar-muted)', 'var(--sidebar-bg)')).toBeGreaterThanOrEqual(4.5);
      expect(check(theme, 'var(--sidebar-text)', 'var(--sidebar-active)')).toBeGreaterThanOrEqual(
        4.5,
      );
    });

    it('gives every status a word in its darker partner and a mark at 3:1 or beside a word', () => {
      const pairs = Object.keys(theme)
        .filter((k) => /^--status-.+-text$/.test(k))
        .map((k) => [k, k.replace(/-text$/, '-bg')] as const);
      expect(pairs.length).toBeGreaterThanOrEqual(6);
      for (const [fg, bg] of pairs)
        expect(check(theme, `var(${fg})`, `var(${bg})`), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
          4.5,
        );
      for (const w of ['--success', '--warning', '--danger', '--info', '--neutral'])
        for (const bg of ['--colour-card', '--colour-bg', `${w}-bg`])
          expect(check(theme, `var(${w})`, `var(${bg})`), `${w} on ${bg}`).toBeGreaterThanOrEqual(
            4.5,
          );
      // Marks: success, critical and info keep 3:1 on white; the amber mark never stands alone.
      for (const m of ['--status-success', '--status-critical', '--status-info'])
        expect(check(theme, `var(${m})`, 'var(--colour-card)'), m).toBeGreaterThanOrEqual(3);
      expect(check(theme, 'var(--colour-on-danger)', 'var(--danger)')).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps copper for marks and large type, and its text partner for words', () => {
      expect(check(theme, 'var(--copper)', 'var(--colour-card)')).toBeGreaterThanOrEqual(3);
      expect(check(theme, 'var(--copper-text)', 'var(--colour-card)')).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps the chart series and the controls visible as marks', () => {
      for (const bg of ['--colour-bg', '--colour-card']) {
        // The named series must read as marks. --chart-other is the standard's deliberately quiet
        // grey for the grouped "Other" bucket, always labelled, so it is not held to 3:1 here.
        for (const s of ['--chart-1', '--chart-2', '--chart-3', '--chart-4'])
          expect(check(theme, `var(${s})`, `var(${bg})`), `${s} on ${bg}`).toBeGreaterThanOrEqual(
            3,
          );
        expect(
          check(theme, 'var(--border-strong)', `var(${bg})`),
          `control border on ${bg}`,
        ).toBeGreaterThanOrEqual(3);
      }
    });

    it('keeps the identity pairs: Ink on Hi-Vis Yellow, and the wordmark on light and on the sidebar', () => {
      expect(theme['--colour-on-accent']).toBe('#1b1f24');
      expect(check(theme, 'var(--colour-on-accent)', 'var(--accent)')).toBeGreaterThanOrEqual(7);
      expect(check(theme, 'var(--accent-text)', 'var(--colour-card)')).toBeGreaterThanOrEqual(4.5);
      expect(check(theme, 'var(--accent-light)', 'var(--sidebar-bg)')).toBeGreaterThanOrEqual(4.5);
      // The yellow itself is never text on a light surface: this is why --accent-text exists.
      expect(check(light, 'var(--accent)', 'var(--colour-card)')).toBeLessThan(3);
    });
  });
}
