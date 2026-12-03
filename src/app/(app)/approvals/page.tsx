// src/app/(app)/approvals/page.tsx
import type { Metadata } from 'next';
import Link from 'next/link';

import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ApprovalActions } from '@/components/workflow/approval-actions';
import { ROLE_LABEL } from '@/engine/permissions/policy';
import { formatDateTime } from '@/lib/format';
import { getRole } from '@/lib/session';
import { listWorkflows } from '@/services/workflows.service';

export const metadata: Metadata = { title: 'Approvals' };
export const dynamic = 'force-dynamic';

export default async function ApprovalsPage() {
  const [role, pending] = await Promise.all([
    getRole(),
    listWorkflows({ status: 'AWAITING_APPROVAL', limit: 50 }),
  ]);

  return (
    <div>
      <PageHeader
        title="Approvals"
        description="Risky steps that a support agent asked for wait here until an admin approves them."
      />

      {pending.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing is waiting"
            description="When a support agent asks for something risky, like a refund, it shows up here."
          />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {pending.map((w) => (
            <li key={w.id}>
              <Card>
                <CardContent className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <p className="font-medium">{w.intent}</p>
                    <p className="text-xs text-muted-foreground">
                      Asked by {ROLE_LABEL[w.actorRole].toLowerCase()} ·{' '}
                      {formatDateTime(w.createdAt)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {w.approvals
                        .filter((a) => a.status === 'PENDING')
                        .map((a) => (
                          <Badge
                            key={a.id}
                            variant="approval"
                            className="font-mono"
                          >
                            {a.action}
                          </Badge>
                        ))}
                      <Link
                        href={`/audit/${w.id}`}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        View trail
                      </Link>
                    </div>
                  </div>
                  <ApprovalActions
                    workflowId={w.id}
                    isAdmin={role === 'ADMIN'}
                  />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
