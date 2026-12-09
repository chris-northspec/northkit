// The scanner's answer to a scan (standard 16, section 16; copied from NorthCore's floor
// feedback standard and trimmed): a right scan gets a short rising tone and one short buzz, a
// refused one a low tone and a double buzz, and both a full-screen word (scan-answer.tsx) that
// never takes a tap. Sound and touch carry the answer when the person isn't looking at the
// phone; the words are always there, so colour is never the only cue. Sound can be turned off
// on the device. Nothing is fetched: the tones are made here.

export type AnswerKind = 'ok' | 'stop';

export const SOUND_KEY = 'northkit:scanner:sound';
export const ANSWER_EVENT = 'northkit:scan-answer';

/** The one answer to a code that matches nothing: it is never a change to anything. */
export const NOT_RECOGNISED = 'Not recognised: nothing has changed.';

export interface Answer {
  kind: AnswerKind;
  /** What was scanned, or why it was refused, in words. */
  words: string;
}

/** Whether this device plays the tones (on unless turned off here). */
export function soundOn(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSound(on: boolean): void {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // A private window or a locked-down device: the tones follow the default.
  }
}

let audio: AudioContext | null = null;

function tone(kind: AnswerKind): void {
  if (!soundOn()) return;
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    audio ??= new Ctx();
    if (audio.state === 'suspended') void audio.resume();
    const notes = kind === 'ok' ? [880, 1320] : [220, 180];
    const length = kind === 'ok' ? 0.07 : 0.16;
    notes.forEach((hz, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      const start = audio!.currentTime + i * (length + 0.03);
      osc.type = kind === 'ok' ? 'sine' : 'square';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(kind === 'ok' ? 0.18 : 0.12, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      osc.connect(gain).connect(audio!.destination);
      osc.start(start);
      osc.stop(start + length + 0.02);
    });
  } catch {
    // A browser that refuses audio still shows the word.
  }
}

/** Answers a scan: the tone, the buzz (where the device can) and the full-screen word. */
export function answer(kind: AnswerKind, words: string): void {
  tone(kind);
  try {
    navigator.vibrate?.(kind === 'ok' ? 40 : [120, 60, 120]);
  } catch {
    // No vibration: the tone and the word carry it.
  }
  window.dispatchEvent(new CustomEvent<Answer>(ANSWER_EVENT, { detail: { kind, words } }));
}
