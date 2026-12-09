'use client';

import { Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ANSWER_EVENT, type Answer } from '@/lib/scanner/feedback';

// The full-screen answer to a scan (standard 16, section 16): Right with a tick, or Stop with
// a cross and the reason, held for 0.7 s (0.9 s for Stop) and gone by itself. It never takes a
// tap, so the next scan is never delayed by a dismissal. It is for the eye only: the tone and
// the vibration are the other channels, and the scan-error line under the picker keeps the words
// (as an alert) for anyone who missed it, so the overlay stays out of the accessibility tree.

const HOLD: Record<Answer['kind'], number> = { ok: 700, stop: 900 };

export function ScanAnswers() {
  const [shown, setShown] = useState<(Answer & { key: number }) | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAnswer = (e: Event) => {
      const a = (e as CustomEvent<Answer>).detail;
      clearTimeout(timer);
      setShown({ ...a, key: Date.now() });
      timer = setTimeout(() => setShown(null), HOLD[a.kind]);
    };
    window.addEventListener(ANSWER_EVENT, onAnswer);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(ANSWER_EVENT, onAnswer);
    };
  }, []);
  if (!shown) return null;
  const ok = shown.kind === 'ok';
  return (
    <div
      key={shown.key}
      className={`scan-answer scan-answer-${shown.kind}`}
      aria-hidden="true"
      data-testid="scan-answer"
    >
      {ok ? (
        <Check className="scan-answer-icon" aria-hidden="true" />
      ) : (
        <X className="scan-answer-icon" aria-hidden="true" />
      )}
      <p className="scan-answer-word">{ok ? 'Right' : 'Stop'}</p>
      <p className="scan-answer-words">{shown.words}</p>
    </div>
  );
}
