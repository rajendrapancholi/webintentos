'use client';

import { useState } from 'react';
import { Inbox } from 'lucide-react';

import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Label, Select } from '@/components/ui/form-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  PermissionBadge,
  RiskBadge,
  StepStatusBadge,
} from '@/components/workflow/status-badges';
import type {
  PermissionDecision,
  RiskLevel,
  StepStatus,
} from '@/types/workflow';

const steps: StepStatus[] = [
  'pending',
  'running',
  'verified',
  'failed',
  'retrying',
  'awaiting_approval',
  'rolled_back',
  'skipped',
];
const decisions: PermissionDecision[] = ['allow', 'deny', 'needs_approval'];
const risks: RiskLevel[] = ['low', 'medium', 'high'];

const payments = [
  {
    id: 'PAY-1041',
    amount: '₹2,499.00',
    label: 'Captured',
    variant: 'success',
  },
  {
    id: 'PAY-1042',
    amount: '₹4,999.00',
    label: 'Failed',
    variant: 'destructive',
  },
  { id: 'PAY-1043', amount: '₹899.00', label: 'Retrying', variant: 'warning' },
] as const;

export default function UiKitPage() {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <PageHeader
        title="UI kit"
        description="Dev-only preview of the shared components. Toggle the theme to check both modes."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Step status</CardTitle>
            <CardDescription>
              One badge per workflow step state.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {steps.map((s) => (
              <StepStatusBadge key={s} status={s} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Permission and risk</CardTitle>
            <CardDescription>Shown on every planned step.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {decisions.map((d) => (
              <PermissionBadge key={d} decision={d} />
            ))}
            {risks.map((r) => (
              <RiskBadge key={r} level={r} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Buttons</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Button>Run workflow</Button>
            <Button variant="secondary">Edit plan</Button>
            <Button variant="outline">View audit</Button>
            <Button variant="ghost">Dismiss</Button>
            <Button variant="destructive">Roll back</Button>
            <Button disabled>Disabled</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Form controls</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kit-search">Search</Label>
              <Input id="kit-search" placeholder="Order or payment ID" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kit-range">Date range</Label>
              <Select id="kit-range" defaultValue="last-month">
                <option value="this-month">This month</option>
                <option value="last-month">Last month</option>
                <option value="last-90">Last 90 days</option>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle>Table</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Payment</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs">{p.id}</TableCell>
                  <TableCell className="tabular text-right">
                    {p.amount}
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.variant}>{p.label}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>

        <Card>
          <EmptyState
            icon={Inbox}
            title="No workflows yet"
            description="Describe a goal in the bar at the top to see the plan here."
          />
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Dialog</CardTitle>
            <CardDescription>
              Native dialog: Esc and backdrop click both close it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => setOpen(true)}>
              Open dialog
            </Button>
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Approve refund?"
        description="This step needs an admin approval before it can run."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => setOpen(false)}>Approve</Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Refund of ₹4,999.00 for PAY-1042 will be issued to the original
          payment method.
        </p>
      </Dialog>
    </div>
  );
}
