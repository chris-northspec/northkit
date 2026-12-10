'use client';

import { useEffect, useState } from 'react';
import type { Density, Theme } from '@northkit/core';

// The preview's try-it controls and swatches (S5-0b). Trying a theme sets data-theme and
// data-density on <html>, the same attributes the root layout sets from the saved choice, so
// the whole app changes at once and nothing is saved until the form below is sent. The swatches
// read each token's computed value from the page itself.

const TOKENS: { name: string; token: string; about: string }[] = [
  {
    name: 'Teal (interactive)',
    token: '--colour-primary',
    about: 'Buttons, links, the current tab',
  },
  {
    name: 'Hi-Vis Yellow (identity)',
    token: '--colour-accent',
    about: 'The mark and the wordmark only; never a status',
  },
  {
    name: 'Tag Brass (accent as text)',
    token: '--accent-text',
    about: 'The accent when it must be words',
  },
  { name: 'Copper (time)', token: '--copper', about: 'Deadlines and the hero card’s spine' },
  { name: 'Ink', token: '--colour-text', about: 'Text' },
  { name: 'Muted text', token: '--colour-text-muted', about: 'Secondary words' },
  { name: 'Paper', token: '--colour-bg', about: 'The page' },
  { name: 'Card', token: '--colour-card', about: 'Surfaces' },
  { name: 'Hairline', token: '--colour-border', about: 'Dividers' },
  { name: 'Success', token: '--colour-success', about: 'Passed, in date, found' },
  { name: 'Warning', token: '--colour-warning', about: 'Due soon, attention' },
  { name: 'Danger', token: '--colour-danger', about: 'Overdue, failed, missing' },
  { name: 'Chart 1', token: '--chart-1', about: 'First series' },
  { name: 'Chart 2', token: '--chart-2', about: 'Second series' },
  { name: 'Chart 3', token: '--chart-3', about: 'Third series' },
  { name: 'Chart 4', token: '--chart-4', about: 'Fourth series' },
  { name: 'Chart other', token: '--chart-other', about: 'Everything after the fourth' },
];

export function ColourSwatches() {
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => {
      const style = getComputedStyle(document.documentElement);
      const next: Record<string, string> = {};
      for (const t of TOKENS) next[t.token] = style.getPropertyValue(t.token).trim() || 'not set';
      setValues(next);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-density'],
    });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', read);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', read);
    };
  }, []);
  return (
    <ul className="plain token-swatches">
      {TOKENS.map((t) => (
        <li key={t.token} className="token-swatch">
          <span
            className="token-swatch-colour"
            style={{ background: `var(${t.token})` }}
            aria-hidden="true"
          />
          <span className="token-swatch-text">
            <strong>{t.name}</strong>
            <span className="code">
              {t.token} · {values[t.token] ?? '…'}
            </span>
            <span className="muted small">{t.about}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AppearanceTry({ theme, density }: { theme: Theme; density: Density }) {
  const [t, setT] = useState<Theme>(theme);
  const [d, setD] = useState<Density>(density);
  useEffect(() => {
    const html = document.documentElement;
    if (t === 'system') html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', t);
    if (d === 'comfortable') html.removeAttribute('data-density');
    else html.setAttribute('data-density', d);
  }, [t, d]);
  return (
    <div className="try-row" role="group" aria-label="Try an appearance">
      <fieldset className="pill-row">
        <legend className="visually-hidden">Theme</legend>
        {(['system', 'light', 'dark'] as Theme[]).map((v) => (
          <label
            key={v}
            className="pill-filter pill-choice"
            aria-current={t === v ? 'true' : undefined}
          >
            <input
              type="radio"
              name="try-theme"
              value={v}
              checked={t === v}
              onChange={() => setT(v)}
              className="visually-hidden"
            />
            {v === 'system' ? 'Follow the device' : v === 'light' ? 'Light' : 'Dark'}
          </label>
        ))}
      </fieldset>
      <fieldset className="pill-row">
        <legend className="visually-hidden">Rows</legend>
        {(['comfortable', 'compact'] as Density[]).map((v) => (
          <label
            key={v}
            className="pill-filter pill-choice"
            aria-current={d === v ? 'true' : undefined}
          >
            <input
              type="radio"
              name="try-density"
              value={v}
              checked={d === v}
              onChange={() => setD(v)}
              className="visually-hidden"
            />
            {v === 'comfortable' ? 'Comfortable' : 'Compact'}
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        Trying changes this page and every other until you reload; saving keeps it.
      </p>
    </div>
  );
}
