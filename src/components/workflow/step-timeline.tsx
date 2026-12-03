import { StateDiffViewer } from '@/components/audit/state-diff-viewer';
import { Badge } from '@/components/ui/badge';
import {
  PermissionBadge,
  RiskBadge,
  StepStatusIcon,
  stepConfig,
} from '@/components/workflow/status-badges';
import type { StepView } from '@/hooks/workflow-reducer';

const ran = (s: StepView) =>
  s.status === 'verified' || s.status === 'rolled_back';

export function StepTimeline({ steps }: { steps: StepView[] }) {
  return (
    <ol className="flex flex-col" aria-label="Workflow steps">
      {steps.map((s, i) => (
        <li key={s.index} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 ? (
            <span
              aria-hidden
              className="absolute left-3 top-7 -ml-px h-[calc(100%-1.5rem)] w-px bg-border"
            />
          ) : null}
          <StepStatusIcon status={s.status} />

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm font-medium leading-6">{s.label}</p>
              <span className="sr-only">{stepConfig[s.status].label}</span>
              {s.viaFallback ? (
                <Badge variant="info">Alternate route</Badge>
              ) : null}
              {s.decision && s.decision !== 'allow' && !ran(s) ? (
                <PermissionBadge decision={s.decision} />
              ) : null}
              {s.mutates ? <RiskBadge level={s.risk} /> : null}
            </div>

            {s.decision &&
            s.decision !== 'allow' &&
            !ran(s) &&
            s.decisionReason ? (
              <p className="text-xs text-muted-foreground">
                {s.decisionReason}
              </p>
            ) : null}
            {s.message ? (
              <p className="text-xs text-muted-foreground">{s.message}</p>
            ) : null}
            {s.ui ? (
              <p className="text-xs text-muted-foreground">{s.ui}</p>
            ) : null}
            {s.note ? (
              <p className="text-xs text-warning-subtle-foreground">{s.note}</p>
            ) : null}
            {s.error ? (
              <p className="rounded-md bg-destructive-subtle px-2 py-1 text-xs text-destructive-subtle-foreground">
                {s.error}
              </p>
            ) : null}
            {s.attempts > 1 ? (
              <p className="text-xs text-muted-foreground">
                Took {s.attempts} attempts
              </p>
            ) : null}
            {s.diff?.length ? <StateDiffViewer diff={s.diff} /> : null}
          </div>

          {s.durationMs !== undefined ? (
            <span className="tabular shrink-0 text-xs text-muted-foreground">
              {s.durationMs} ms
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
