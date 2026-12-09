import Link from 'next/link';
import { Columns3, List } from 'lucide-react';

// The list and board switch (standard 16, section 11.3; copied from NorthFend): the same
// records as rows or as a board of columns by stage. One control; the list is the default and
// the choice is in the address, so a reload or a shared link shows the same. When the records
// can't make a board (a view of one stage), the board option is shown disabled with the reason
// beside it.

export function ViewSwitch({
  board,
  listHref,
  boardHref,
  boardUnavailable,
}: {
  board: boolean;
  listHref: string;
  boardHref: string;
  /** Why the board can't be shown for this view, e.g. "Choose Out to see the board". */
  boardUnavailable?: string;
}) {
  return (
    <div className="view-switch-wrap">
      <div className="view-switch" role="group" aria-label="Show as">
        <Link className="view-option" href={listHref} aria-current={board ? undefined : 'true'}>
          <List size={16} aria-hidden="true" />
          List
        </Link>
        {boardUnavailable ? (
          <span
            className="view-option"
            role="link"
            aria-disabled="true"
            aria-describedby="board-unavailable"
          >
            <Columns3 size={16} aria-hidden="true" />
            Board
          </span>
        ) : (
          <Link className="view-option" href={boardHref} aria-current={board ? 'true' : undefined}>
            <Columns3 size={16} aria-hidden="true" />
            Board
          </Link>
        )}
      </div>
      {boardUnavailable ? (
        <span className="hint" id="board-unavailable">
          {boardUnavailable}
        </span>
      ) : null}
    </div>
  );
}
