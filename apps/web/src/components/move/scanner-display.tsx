'use client';

import { useEffect, useState } from 'react';
import { setSound, soundOn } from '@/lib/scanner/feedback';

// The scanner's display choices (standard 16, section 16; copied from NorthCore's S5 scanner
// contrast and trimmed), kept on this device: High contrast (black on white, heavier edges and
// larger type, for a yard in sunlight or a dim cage) and Sound. Dark-on-light stays the
// default. The choice is a data attribute on the page, which the scanner's rules read, and it
// comes off when the scanner is left.

const CONTRAST_KEY = 'northkit:scanner:contrast';

function highStored(): boolean {
  try {
    return window.localStorage.getItem(CONTRAST_KEY) === 'high';
  } catch {
    return false;
  }
}

function applyContrast(high: boolean) {
  const root = document.documentElement;
  if (high) root.dataset.scannerContrast = 'high';
  else delete root.dataset.scannerContrast;
}

/** Applies the device's choices while a scanner screen is open. */
export function ScannerDisplay() {
  const [high, setHigh] = useState(false);
  const [sound, setSoundState] = useState(true);
  useEffect(() => {
    const h = highStored();
    setHigh(h);
    setSoundState(soundOn());
    applyContrast(h);
    return () => applyContrast(false);
  }, []);
  return (
    <div className="scan-display" role="group" aria-label="Display">
      <button
        type="button"
        className="button button-quiet"
        aria-pressed={high}
        onClick={() => {
          const next = !high;
          try {
            window.localStorage.setItem(CONTRAST_KEY, next ? 'high' : 'standard');
          } catch {
            // A locked-down device: the choice lasts until the page is left.
          }
          applyContrast(next);
          setHigh(next);
        }}
      >
        High contrast {high ? 'on' : 'off'}
      </button>
      <button
        type="button"
        className="button button-quiet"
        aria-pressed={sound}
        onClick={() => {
          const next = !sound;
          setSound(next);
          setSoundState(next);
        }}
      >
        Sound {sound ? 'on' : 'off'}
      </button>
    </div>
  );
}
