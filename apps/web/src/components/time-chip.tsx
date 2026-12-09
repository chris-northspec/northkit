import { Clock } from 'lucide-react';

// The copper time chip (standard 16, section 10.3; copied from NorthFend): how long is left
// against a deadline, in three phases as time runs out. Copper means "time" across the suite,
// so the clock is copper while there is time left, amber when it is short and red once it has
// passed; the word ("Due soon", "Overdue") always carries the phase, so it never rests on
// colour. The time is in tabular figures and never in copper. One threshold per kind of
// deadline: a time is "Due soon" in its last 4 hours, a date on its own day. NorthKit's
// deadlines are mostly dates in the depot's time zone: a due-back date, a transfer's expected
// date, an inspection's due date.
//
// A chip is never a button: a row that links does the linking. It is worked out when the page
// is drawn and doesn't count down live, so it is never announced.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A time is "Due soon" in its last 4 hours. */
export const WARN_HOURS = 4;

/** Today as YYYY-MM-DD in the depot's time zone (UK by default). */
export function dayIn(at: Date, timeZone = 'Europe/London'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** "2 d", "3 h 10 m", "25 m": hours and minutes under a day, then days. */
function span(ms: number): string {
  if (ms >= DAY) return `${Math.floor(ms / DAY)} d`;
  const h = Math.floor(ms / HOUR);
  const m = Math.floor((ms % HOUR) / 60_000);
  return h ? `${h} h${m ? ` ${m} m` : ''}` : `${Math.max(1, m)} m`;
}

type Phase = 'left' | 'soon' | 'late' | 'paused';

function Chip({ phase, word, time }: { phase: Phase; word?: string; time?: string }) {
  return (
    <span className={`time-chip time-${phase}`}>
      <Clock className="time-clock" size={14} aria-hidden="true" />
      {word ? <span className="time-word">{word}</span> : null}
      {word && time ? <span aria-hidden="true">·</span> : null}
      {time ? <span className="num">{time}</span> : null}
    </span>
  );
}

/**
 * The chip for a deadline: a time (`due`) or a date (`dueOn`, YYYY-MM-DD in the depot's
 * zone). Nothing once the work is done, or when there is no deadline or more than a day
 * left on a time (the date beside it says when).
 */
export function TimeChip({
  due,
  dueOn,
  done = false,
  paused = false,
  now = new Date(),
  timeZone,
}: {
  due?: Date | null;
  dueOn?: string | null;
  done?: boolean;
  paused?: boolean;
  now?: Date;
  /** The depot's time zone for a date deadline; UK by default. */
  timeZone?: string;
}) {
  if (done) return null;
  if (paused && (due || dueOn)) return <Chip phase="paused" word="Clock paused" />;
  if (due) {
    const left = due.getTime() - now.getTime();
    if (left < 0) return <Chip phase="late" word="Overdue" time={span(-left)} />;
    if (left <= WARN_HOURS * HOUR)
      return <Chip phase="soon" word="Due soon" time={`${span(left)} left`} />;
    if (left < DAY) return <Chip phase="left" time={`${span(left)} left`} />;
    return null;
  }
  if (dueOn) {
    const days = daysBetween(dayIn(now, timeZone), dueOn);
    if (days < 0) return <Chip phase="late" word="Overdue" time={`${-days} d`} />;
    if (days === 0) return <Chip phase="soon" word="Due today" />;
    if (days <= 7) return <Chip phase="left" time={days === 1 ? 'Tomorrow' : `In ${days} d`} />;
  }
  return null;
}
