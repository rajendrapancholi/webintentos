'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import { ListChecks, Play, Undo2, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ResultCard } from '@/components/workflow/result-card';
import { StepTimeline } from '@/components/workflow/step-timeline';
import { canRun, useWorkflowStore } from '@/hooks/use-workflow-store';
import type { IntentKind } from '@/engine/types';
import { cn } from '@/lib/utils';

const PlanGraph = dynamic(
  () => import('./plan-graph').then((m) => m.PlanGraph),
  {
    ssr: false,
    loading: () => <div className="h-40 animate-pulse rounded-xl bg-muted" />,
  },
);

const EXAMPLES = [
  'Compare Nimbus Air, Aster 14 and Vertex Studio',
  'Find why PAY-1042 failed',
  "Prepare a report using last month's data",
  'Cancel order ORD-2044 and refund it',
  'Show failed payments',
];

const KIND_LABEL: Record<IntentKind, string> = {
  compare_products: 'Compare products',
  explain_payment_failure: 'Explain a failed payment',
  prepare_report: 'Prepare a report',
  refund_payment: 'Refund a payment',
  cancel_order: 'Cancel an order',
  cancel_and_refund: 'Cancel an order and refund it',
  show_orders: 'Show orders',
  show_payments: 'Show payments',
};

const DESKTOP = '(min-width: 80rem)';
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(DESKTOP);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const useIsDesktop = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => true,
  );

function Banner({
  tone,
  title,
  children,
}: {
  tone: 'destructive' | 'approval' | 'info' | 'success' | 'warning';
  title: string;
  children?: React.ReactNode;
}) {
  const cls = {
    destructive: 'bg-destructive-subtle text-destructive-subtle-foreground',
    approval: 'bg-approval-subtle text-approval-subtle-foreground',
    info: 'bg-info-subtle text-info-subtle-foreground',
    success: 'bg-success-subtle text-success-subtle-foreground',
    warning: 'bg-warning-subtle text-warning-subtle-foreground',
  }[tone];
  return (
    <div className={cn('rounded-xl p-3 text-sm', cls)}>
      <p className="font-medium">{title}</p>
      {children ? (
        <div className="mt-1 flex flex-col gap-2 text-[13px]">{children}</div>
      ) : null}
    </div>
  );
}

function headline(
  phase: string,
  outcome?: { type: string; rolledBack?: boolean },
) {
  switch (phase) {
    case 'interpreting':
      return 'Understanding…';
    case 'clarifying':
      return 'Needs a detail';
    case 'planned':
      return 'Ready to run';
    case 'awaiting_approval':
      return 'Waiting for approval';
    case 'denied':
      return 'Not allowed';
    case 'running':
      return 'Running';
    case 'message':
      return '';
    case 'finished':
      return outcome?.type === 'completed'
        ? 'Completed'
        : outcome?.type === 'rolled_back'
          ? 'Undone'
          : outcome?.type === 'failed'
            ? outcome.rolledBack
              ? 'Rolled back'
              : 'Failed'
            : 'Done';
    default:
      return '';
  }
}

export function WorkflowPanel() {
  const s = useWorkflowStore();
  const isDesktop = useIsDesktop();
  const running = s.phase === 'running';
  const runnable = canRun(s);
  const outcome = s.run.outcome;
  const firstDenied = s.run.steps.find((x) => x.decision === 'deny');
  const canUndo =
    s.phase === 'finished' &&
    outcome?.type === 'completed' &&
    s.role === 'ADMIN' &&
    s.run.steps.some((x) => x.mutates && x.status === 'verified');
  const status = headline(s.phase, outcome);

  return (
    <>
      {s.open ? (
        <div
          className="fixed inset-0 z-30 bg-black/40 xl:hidden"
          onClick={() => s.setOpen(false)}
          aria-hidden
        />
      ) : null}

      <aside
        aria-label="Workflow"
        data-open={s.open}
        inert={!isDesktop && !s.open}
        className="fixed inset-y-0 right-0 z-40 flex w-[min(24rem,100vw)] translate-x-full flex-col border-l bg-card shadow-lg transition-transform data-[open=true]:translate-x-0 xl:static xl:z-auto xl:w-(--workflow-panel-width) xl:shrink-0 xl:translate-x-0 xl:shadow-none"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium">Workflow</h2>
            <span aria-live="polite" className="text-xs text-muted-foreground">
              {status}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="xl:hidden"
            aria-label="Close workflow panel"
            onClick={() => s.setOpen(false)}
          >
            <X className="size-4" aria-hidden />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          {s.phase === 'idle' ? (
            <div className="flex flex-1 flex-col justify-center">
              <EmptyState
                icon={ListChecks}
                title="No workflow yet"
                description="Type a goal in the bar above. The plan, permission checks and each verified step will appear here."
              />
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">
                  Try one of these:
                </p>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => void s.submit(ex)}
                    className="rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">You asked</p>
                <p className="rounded-xl bg-muted px-3 py-2 text-sm">
                  {s.text}
                </p>
                {s.kind ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Understood as</span>
                    <span className="font-medium text-foreground">
                      {KIND_LABEL[s.kind]}
                    </span>
                    <Badge variant={s.source === 'llm' ? 'primary' : 'neutral'}>
                      {s.source === 'llm' ? 'AI' : 'Rules'}
                    </Badge>
                  </div>
                ) : null}
                {s.fallbackReason ? (
                  <p className="text-xs text-muted-foreground">
                    AI was not used ({s.fallbackReason}); the built-in rules
                    understood it instead.
                  </p>
                ) : null}
              </div>

              {s.assumptions.length ? (
                <Banner tone="info" title="What I assumed">
                  <ul className="list-disc pl-4">
                    {s.assumptions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </Banner>
              ) : null}

              {s.phase === 'interpreting' ? (
                <div
                  className="h-16 animate-pulse rounded-xl bg-muted"
                  aria-hidden
                />
              ) : null}

              {s.phase === 'message' ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">{s.message}</p>
                  {s.suggestions?.length ? (
                    <div className="flex flex-col gap-1.5">
                      {s.suggestions.map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => void s.submit(ex)}
                          className="rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {s.phase === 'denied' ? (
                <Banner
                  tone="destructive"
                  title="This is not allowed for your role"
                >
                  <p>{firstDenied?.decisionReason ?? s.message}</p>
                  <p>
                    Nothing was changed. The attempt is saved in the audit
                    trail.
                  </p>
                </Banner>
              ) : null}

              {s.phase === 'awaiting_approval' ? (
                <Banner tone="approval" title="Waiting for an admin's approval">
                  <p>
                    {
                      s.run.steps.find((x) => x.decision === 'needs_approval')
                        ?.decisionReason
                    }
                  </p>
                  {s.role === 'ADMIN' ? (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => void s.decide('approve')}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void s.decide('reject')}
                      >
                        Reject
                      </Button>
                    </div>
                  ) : (
                    <p>
                      An admin can approve it here or on the Approvals page.
                      This panel updates by itself.
                    </p>
                  )}
                </Banner>
              ) : null}

              {s.replannedNote ? (
                <Banner tone="info" title="Planned around your permissions">
                  <p>{s.replannedNote}</p>
                </Banner>
              ) : null}
              {s.error ? (
                <Banner tone="destructive" title="Something went wrong">
                  <p>{s.error}</p>
                </Banner>
              ) : null}

              {s.run.steps.length ? (
                <section className="flex flex-col gap-3" aria-label="Plan">
                  <h3 className="text-sm font-medium">
                    Plan · {s.run.steps.length}{' '}
                    {s.run.steps.length === 1 ? 'step' : 'steps'}
                  </h3>
                  <PlanGraph steps={s.run.steps} />
                  <StepTimeline steps={s.run.steps} />
                </section>
              ) : null}

              {s.run.replans.length ? (
                <Banner tone="warning" title="I changed the route">
                  <p>
                    {s.run.replans.at(-1)!.failedAction} failed (
                    {s.run.replans.at(-1)!.error}), so I found another way to
                    reach the same goal.
                  </p>
                </Banner>
              ) : null}

              {outcome?.type === 'completed' ? (
                <Banner
                  tone="success"
                  title={`Done in ${outcome.summary.steps} ${outcome.summary.steps === 1 ? 'step' : 'steps'}`}
                />
              ) : null}
              {outcome?.type === 'failed' ? (
                <Banner
                  tone="destructive"
                  title={
                    outcome.needsManualReview
                      ? 'Needs manual review'
                      : outcome.rolledBack
                        ? 'Failed, and the changes were rolled back'
                        : 'Failed'
                  }
                >
                  <p>{outcome.reason}</p>
                  {s.run.rollbackReason ? (
                    <p>
                      Everything this workflow changed was undone, so nothing is
                      left half-done.
                    </p>
                  ) : null}
                </Banner>
              ) : null}
              {outcome?.type === 'rolled_back' ? (
                <Banner tone="warning" title="Undone">
                  <p>
                    {outcome.undone}{' '}
                    {outcome.undone === 1 ? 'change was' : 'changes were'}{' '}
                    reverted.
                  </p>
                </Banner>
              ) : null}

              <ResultCard run={s.run} />
            </>
          )}
        </div>

        {s.phase !== 'idle' &&
        s.phase !== 'interpreting' &&
        s.phase !== 'clarifying' ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t p-3">
            {s.phase === 'planned' ? (
              runnable ? (
                <Button onClick={() => void s.run_()}>
                  <Play className="size-4" aria-hidden /> Run workflow
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Only the person who asked ({s.actorRole?.toLowerCase()}) or an
                  admin can run this.
                </p>
              )
            ) : null}
            {canUndo ? (
              <Button variant="outline" onClick={() => void s.undo()}>
                <Undo2 className="size-4" aria-hidden /> Undo changes
              </Button>
            ) : null}
            {!running ? (
              <Button variant="ghost" className="ml-auto" onClick={s.reset}>
                New request
              </Button>
            ) : null}
          </div>
        ) : null}
      </aside>
    </>
  );
}
