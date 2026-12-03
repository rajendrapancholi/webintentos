// src/app/(app)/audit/[id]/page.tsx
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';

import { AuditTimeline } from '@/components/audit/audit-timeline';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  PermissionBadge,
  RiskBadge,
  WorkflowStatusBadge,
} from '@/components/workflow/status-badges';
import { listAudit, verifyAuditChain } from '@/engine/audit/audit-log';
import { formatDateTime } from '@/lib/format';
import { getWorkflow } from '@/services/workflows.service';

export const metadata: Metadata = { title: 'Audit trail' };
export const dynamic = 'force-dynamic';

export default async function AuditDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const wf = await getWorkflow(id);
  if (!wf) notFound();

  const [events, integrity] = await Promise.all([
    listAudit({ workflowId: id, limit: 500 }),
    verifyAuditChain(id),
  ]);
  const { doc } = wf;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={wf.intent}
        description={`Asked by ${wf.actorRole.toLowerCase()} on ${formatDateTime(wf.createdAt)}`}
        actions={
          <>
            <WorkflowStatusBadge status={wf.status} />
            <Link href="/audit">
              <Button variant="outline" size="sm">
                All requests
              </Button>
            </Link>
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 text-sm">
          {integrity.ok ? (
            <>
              <ShieldCheck className="size-5 text-success" aria-hidden />
              <p>
                <span className="font-medium">Trail verified.</span>{' '}
                {integrity.checked} events, each linked to the one before by a
                hash. None was changed or removed.
              </p>
            </>
          ) : (
            <>
              <ShieldAlert className="size-5 text-destructive" aria-hidden />
              <p>
                <span className="font-medium text-destructive">
                  Trail broken at event #{integrity.seq}.
                </span>{' '}
                {integrity.reason}.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="overflow-hidden">
          <CardHeader className="border-b pb-3">
            <CardTitle>Events</CardTitle>
          </CardHeader>
          <AuditTimeline events={events} />
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Plan and permissions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {doc.assumptions.length ? (
              <ul className="list-disc pl-4 text-xs text-muted-foreground">
                {doc.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            ) : null}
            <ol className="flex flex-col gap-3">
              {doc.plan.steps.map((s) => {
                const d = doc.verdict.steps.find(
                  (v) => v.stepIndex === s.index,
                );
                return (
                  <li key={s.index} className="flex flex-col gap-1">
                    <p className="font-medium">{s.label}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {d ? <PermissionBadge decision={d.decision} /> : null}
                      {s.mutates ? <RiskBadge level={s.risk} /> : null}
                      <Badge variant="neutral" className="font-mono">
                        {s.action}
                      </Badge>
                    </div>
                    {d && d.decision !== 'allow' ? (
                      <p className="text-xs text-muted-foreground">
                        {d.reason}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            {doc.error ? (
              <p className="rounded-lg bg-destructive-subtle p-2 text-xs text-destructive-subtle-foreground">
                {doc.error}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
