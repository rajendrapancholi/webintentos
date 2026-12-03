import { ArrowRight } from 'lucide-react';

import type { DiffEntry } from '@/engine/state/diff';
import { formatInr } from '@/lib/format';

function show(path: string, v: unknown) {
  if (v === undefined) return 'none';
  if (typeof v === 'number' && path.endsWith('Paise')) return formatInr(v);
  return typeof v === 'string' ? v : JSON.stringify(v);
}

export function StateDiffViewer({ diff }: { diff: DiffEntry[] }) {
  if (!diff.length) return null;
  return (
    <dl className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-2">
      {diff.map((d) => (
        <div
          key={d.path}
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
        >
          <dt className="font-mono text-muted-foreground">{d.path}</dt>
          <dd className="flex items-center gap-1.5">
            <span className="rounded bg-destructive-subtle px-1.5 py-0.5 font-mono text-destructive-subtle-foreground">
              {show(d.path, d.from)}
            </span>
            <ArrowRight
              className="size-3 text-muted-foreground"
              aria-label="changed to"
            />
            <span className="rounded bg-success-subtle px-1.5 py-0.5 font-mono text-success-subtle-foreground">
              {show(d.path, d.to)}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
