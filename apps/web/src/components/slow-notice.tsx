'use client';

import { Hourglass } from 'lucide-react';
import { useEffect, useState } from 'react';

// The slow state (standard 16, section 15; copied from NorthFend): after 5 seconds a page
// that is still loading says so above its skeleton, which stays under it. It is read out
// politely.

const AFTER_MS = 5000;

export function SlowNotice() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      {slow ? (
        <p className="notice notice-info">
          <Hourglass className="notice-mark" size={18} aria-hidden="true" />
          <span>This is taking longer than usual. We’re still working on it.</span>
        </p>
      ) : null}
    </div>
  );
}
