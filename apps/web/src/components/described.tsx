import type { ReactNode } from 'react';

/**
 * A described section (standard 16, 10.6; the settings and record pages): the heading and one
 * sentence on what the section is for on the left, its fields or facts on the right, one column
 * in a narrow space (a container query in components.css). Several on a page sit on one quiet
 * surface, divided by hairlines, never a card each.
 */
export function Described({
  id,
  headingId,
  title,
  about,
  children,
}: {
  id?: string;
  headingId: string;
  title: string;
  about: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="panel described" aria-labelledby={headingId}>
      <div className="described-inner">
        <div className="described-head">
          <h2 id={headingId}>{title}</h2>
          <p>{about}</p>
        </div>
        <div className="described-body">{children}</div>
      </div>
    </section>
  );
}
