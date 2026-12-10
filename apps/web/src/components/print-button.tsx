'use client';

import { Printer } from 'lucide-react';

/** Prints the page: the print stylesheet keeps the heading, the filters in words and the table. */
export function PrintButton() {
  return (
    <button type="button" className="button" onClick={() => window.print()}>
      <Printer size={16} className="icon" aria-hidden="true" />
      Print
    </button>
  );
}
