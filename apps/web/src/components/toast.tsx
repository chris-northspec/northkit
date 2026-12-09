'use client';

import { CircleCheck, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

// Toasts (standard 16, sections 10.6 and 11.9; copied from NorthFend, Industrial PR B). A quick
// action that worked ("Copied ASH-PT-013.") says so in a toast at the foot of the screen: a
// white card with a hairline, a status edge and a word first, so status never rests on colour.
// It goes after 5 seconds, and waits while it is pointed at or focused. Focus never jumps to
// it, it is read out politely, and under reduced motion it appears without sliding.
//
// No toast offers Undo yet. Undo is offered only where the server can reverse an action for
// the whole window (11.9): a check-out, check-in or transfer is an append-only movement that
// is never updated in place, so none has one (K41).
//
// Errors are never toasts: they stay beside the thing that failed until it is fixed.

const EVENT = 'northkit:toast';
const LIFE_MS = 5000;
const MAX = 3;

/** Show a short confirmation, e.g. `showToast('Copied ASH-PT-013.')`. */
export function showToast(message: string) {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: message }));
}

interface Item {
  id: number;
  message: string;
}

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const drop = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((now) => now.filter((t) => t.id !== id));
  }, []);
  const start = useCallback(
    (id: number) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        setTimeout(() => drop(id), LIFE_MS),
      );
    },
    [drop],
  );
  const pause = (id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  };

  useEffect(() => {
    const show = (e: Event) => {
      const message = (e as CustomEvent<string>).detail;
      const id = next.current++;
      setItems((now) => [...now, { id, message }].slice(-MAX));
      start(id);
    };
    window.addEventListener(EVENT, show);
    const all = timers.current;
    return () => {
      window.removeEventListener(EVENT, show);
      all.forEach((t) => clearTimeout(t));
    };
  }, [start]);

  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className="toast"
          onMouseEnter={() => pause(t.id)}
          onMouseLeave={() => start(t.id)}
          onFocus={() => pause(t.id)}
          onBlur={() => start(t.id)}
        >
          <CircleCheck className="toast-mark" size={18} aria-hidden="true" />
          <p className="toast-text">{t.message}</p>
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => drop(t.id)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
