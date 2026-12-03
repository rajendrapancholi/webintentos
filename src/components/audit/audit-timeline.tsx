import { StateDiffViewer } from '@/components/audit/state-diff-viewer';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import type { DiffEntry } from '@/engine/state/diff';
import { formatDateTime } from '@/lib/format';

interface AuditRow {
  id: string;
  type: string;
  actorRole: string;
  createdAt: Date;
  payload: unknown;
}

type P = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const seqOf = (p: P) => (p._chain?.seq as number | undefined) ?? 0;

function tone(type: string): BadgeVariant {
  if (/(failed|rejected|denied)/.test(type)) return 'destructive';
  if (/(verified|completed|approved)/.test(type)) return 'success';
  if (/(retrying|rolled_back|replanned|rollback)/.test(type)) return 'warning';
  if (type.startsWith('approval')) return 'approval';
  if (type === 'permission.decided') return 'info';
  return 'neutral';
}

function summarize(type: string, p: P): string {
  switch (type) {
    case 'intent.interpreted':
      return `“${p.text}” → ${p.kind ?? p.status ?? 'unknown'} (${p.source ?? 'rules'})`;
    case 'plan.created':
      return `${p.steps?.length ?? 0} steps planned${p.replannedForPermissions ? ', around a permission denial' : ''}`;
    case 'permission.decided':
      return `Decision: ${String(p.decision).replace('_', ' ')}`;
    case 'approval.requested':
      return `Approval needed for ${p.action}`;
    case 'approval.approved':
      return `Approved: ${p.action}`;
    case 'approval.rejected':
      return `Rejected: ${p.action}`;
    case 'workflow.started':
      return `Started ${p.steps?.length ?? 0} steps`;
    case 'step.started':
      return `${p.action} (attempt ${p.attempt})`;
    case 'step.retrying':
      return `${p.error}`;
    case 'step.verified':
      return `${p.action}: ${p.message}`;
    case 'step.failed':
      return `${p.action}: ${p.error}`;
    case 'workflow.replanned':
      return `${p.failedAction} failed, so the route was changed`;
    case 'rollback.started':
      return String(p.reason ?? '');
    case 'step.rolled_back':
      return String(p.action ?? '');
    case 'step.rollback_failed':
      return `${p.action}: ${p.error}`;
    case 'workflow.completed':
      return `${p.summary?.steps} steps in ${p.summary?.durationMs} ms`;
    case 'workflow.failed':
      return String(p.reason ?? '');
    case 'workflow.rolled_back':
      return `${p.undone} changes undone`;
    default:
      return '';
  }
}

export function AuditTimeline({ events }: { events: AuditRow[] }) {
  const rows = events
    .map((e) => ({ e, p: (e.payload ?? {}) as P }))
    .sort((a, b) => seqOf(a.p) - seqOf(b.p));

  return (
    <ol className="flex flex-col divide-y" aria-label="Audit events">
      {rows.map(({ e, p }) => {
        const { _chain, ...body } = p;
        const diff = (Array.isArray(p.diff) ? p.diff : []) as DiffEntry[];
        return (
          <li key={e.id} className="flex flex-col gap-1.5 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="tabular w-6 text-xs text-muted-foreground">
                #{_chain?.seq ?? '-'}
              </span>
              <Badge variant={tone(e.type)} className="font-mono">
                {e.type}
              </Badge>
              <Badge variant="neutral">{e.actorRole.toLowerCase()}</Badge>
              <span className="tabular ml-auto text-xs text-muted-foreground">
                {formatDateTime(e.createdAt)}
              </span>
            </div>
            <p className="pl-9 text-sm">{summarize(e.type, p)}</p>
            {diff.length ? (
              <div className="pl-9">
                <StateDiffViewer diff={diff} />
              </div>
            ) : null}
            <details className="pl-9 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                Raw event
              </summary>
              <pre className="mt-1.5 max-h-64 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] leading-relaxed">
                {JSON.stringify(body, null, 2)}
              </pre>
              {_chain ? (
                <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">
                  hash {_chain.hash}
                  {_chain.prev
                    ? ` · prev ${String(_chain.prev).slice(0, 12)}…`
                    : ''}
                </p>
              ) : null}
            </details>
          </li>
        );
      })}
    </ol>
  );
}
