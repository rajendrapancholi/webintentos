'use client';

import { useEffect, useState } from 'react';

export function ApprovalsBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(
          '/api/workflows?status=AWAITING_APPROVAL&limit=100',
          { cache: 'no-store' },
        );
        if (res.ok && alive)
          setCount(
            ((await res.json()) as { workflows: unknown[] }).workflows.length,
          );
      } catch {}
    };
    void load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!count) return null;
  return (
    <span
      className="ml-auto rounded-full bg-approval px-1.5 py-0.5 text-[10px] font-semibold leading-none text-approval-foreground"
      aria-label={`${count} pending`}
    >
      {count}
    </span>
  );
}
