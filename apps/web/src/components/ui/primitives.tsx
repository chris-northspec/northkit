import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

// The building blocks (standard 13, restyled to standard 16): the eyebrow, the card's plain
// icon, the card header and the person with their initials. Statuses are the shared pill. The stat card and
// sparkline went with the KPI band (standard 16, 10.5: a metric list, not a grid of cards).
// Server components: nothing here needs a browser. The row menu is components/row-menu.tsx.

export function Eyebrow({
  children,
  tone,
  id,
}: {
  children: ReactNode;
  tone?: 'hero' | 'danger' | 'warning';
  id?: string;
}) {
  return (
    <p id={id} className={`eyebrow${tone ? ` eyebrow-${tone}` : ''}`}>
      {children}
    </p>
  );
}

/** A card's icon: a plain line icon in secondary text, never a tinted square (standard 16, 10.7). */
export function IconChip({ icon: Icon }: { icon: LucideIcon; neutral?: boolean }) {
  return (
    <span className="icon-chip" aria-hidden="true">
      <Icon size={20} className="icon" />
    </span>
  );
}

/** A card header: an icon chip or an eyebrow, a title, a muted meta line and one quiet action. */
export function CardHead({
  icon,
  eyebrow,
  title,
  meta,
  action,
  headingId,
  level = 2,
}: {
  icon?: LucideIcon;
  eyebrow?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  headingId?: string;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="card-head">
      {icon ? <IconChip icon={icon} /> : null}
      <div className="card-head-text">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <Heading id={headingId} className="card-title">
          {title}
        </Heading>
        {meta ? <p className="card-meta">{meta}</p> : null}
      </div>
      {action ? <div className="card-action">{action}</div> : null}
    </div>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0]![0] ?? '') + (parts.length > 1 ? (parts.at(-1)![0] ?? '') : '')).toUpperCase();
}

/** A person as initials in a 24 px circle followed by the name. */
export function Person({ name }: { name: string | null }) {
  if (!name) return <span className="muted">—</span>;
  return (
    <span className="person">
      <span className="avatar" aria-hidden="true">
        {initials(name)}
      </span>
      <span>{name}</span>
    </span>
  );
}
