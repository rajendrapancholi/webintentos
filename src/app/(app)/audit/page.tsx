// src/app/(app)/audit/page.tsx
import type { Metadata } from 'next';
import Link from 'next/link';

import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Label, Select } from '@/components/ui/form-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { WorkflowStatusBadge } from '@/components/workflow/status-badges';
import { formatDateTime } from '@/lib/format';
import { first, type SearchParams } from '@/lib/params';
import { listWorkflows } from '@/services/workflows.service';
import { WORKFLOW_STATUSES } from '@/types/db';

export const metadata: Metadata = { title: 'Audit trail' };
export const dynamic = 'force-dynamic';

// State URL mein: ?status=FAILED
export default async function AuditPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const status = WORKFLOW_STATUSES.find((s) => s === first(sp.status));
  const workflows = await listWorkflows({ status, limit: 50 });

  return (
    <div>
      <PageHeader
        title="Audit trail"
        description="Every request, plan, permission decision, step and rollback is recorded. Open one to see the full trail."
      />

      <form className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="status">Status</Label>
          <Select
            id="status"
            name="status"
            defaultValue={status ?? ''}
            className="w-48"
          >
            <option value="">All statuses</option>
            {WORKFLOW_STATUSES.filter(
              (s) => s !== 'AWAITING_CLARIFICATION',
            ).map((s) => (
              <option key={s} value={s}>
                {s.toLowerCase().replace('_', ' ')}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      <Card className="overflow-hidden">
        {workflows.length === 0 ? (
          <EmptyState
            title="Nothing recorded yet"
            description="Ask for something in the bar at the top. Every request shows up here."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Request</TableHead>
                <TableHead>By</TableHead>
                <TableHead className="text-right">Steps</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workflows.map((w) => (
                <TableRow key={w.id}>
                  <TableCell
                    className="max-w-72 truncate font-medium"
                    title={w.intent}
                  >
                    {w.intent}
                  </TableCell>
                  <TableCell>
                    <Badge variant="neutral">{w.actorRole.toLowerCase()}</Badge>
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {w.stepCount}
                  </TableCell>
                  <TableCell className="tabular whitespace-nowrap text-muted-foreground">
                    {formatDateTime(w.createdAt)}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <WorkflowStatusBadge status={w.status} />
                      {w.denied ? (
                        <Badge variant="destructive">Denied</Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/audit/${w.id}`}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      View trail
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
