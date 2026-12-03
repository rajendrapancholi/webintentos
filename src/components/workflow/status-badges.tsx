import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  ShieldX,
  Undo2,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';

import { Badge, badgeVariants, type BadgeVariant } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { WorkflowStatus } from '@/types/db';
import type {
  PermissionDecision,
  RiskLevel,
  StepStatus,
} from '@/types/workflow';

export type BadgeConfig = {
  label: string;
  variant: BadgeVariant;
  icon?: LucideIcon;
  spin?: boolean;
};

export const stepConfig: Record<StepStatus, BadgeConfig> = {
  pending: { label: 'Pending', variant: 'neutral', icon: CircleDashed },
  running: {
    label: 'Running',
    variant: 'primary',
    icon: LoaderCircle,
    spin: true,
  },
  verified: { label: 'Verified', variant: 'success', icon: CircleCheck },
  failed: { label: 'Failed', variant: 'destructive', icon: CircleX },
  retrying: { label: 'Retrying', variant: 'warning', icon: RotateCw },
  awaiting_approval: {
    label: 'Needs approval',
    variant: 'approval',
    icon: UserCheck,
  },
  rolled_back: { label: 'Rolled back', variant: 'warning', icon: Undo2 },
  skipped: { label: 'Skipped', variant: 'neutral', icon: CircleMinus },
};

const permissionConfig: Record<PermissionDecision, BadgeConfig> = {
  allow: { label: 'Allowed', variant: 'success', icon: ShieldCheck },
  deny: { label: 'Denied', variant: 'destructive', icon: ShieldX },
  needs_approval: {
    label: 'Needs approval',
    variant: 'approval',
    icon: UserCheck,
  },
};

const workflowConfig: Record<WorkflowStatus, BadgeConfig> = {
  PLANNED: { label: 'Ready', variant: 'info', icon: CircleDashed },
  AWAITING_CLARIFICATION: {
    label: 'Needs detail',
    variant: 'neutral',
    icon: CircleDashed,
  },
  AWAITING_APPROVAL: {
    label: 'Needs approval',
    variant: 'approval',
    icon: UserCheck,
  },
  RUNNING: {
    label: 'Running',
    variant: 'primary',
    icon: LoaderCircle,
    spin: true,
  },
  COMPLETED: { label: 'Completed', variant: 'success', icon: CircleCheck },
  FAILED: { label: 'Failed', variant: 'destructive', icon: CircleX },
  ROLLED_BACK: { label: 'Rolled back', variant: 'warning', icon: Undo2 },
};

const riskConfig: Record<RiskLevel, BadgeConfig> = {
  low: { label: 'Low risk', variant: 'success' },
  medium: { label: 'Medium risk', variant: 'warning' },
  high: { label: 'High risk', variant: 'destructive' },
};

function ConfiguredBadge({ config }: { config: BadgeConfig }) {
  const Icon = config.icon;
  return (
    <Badge variant={config.variant}>
      {Icon ? (
        <Icon
          className={cn('size-3', config.spin && 'animate-spin')}
          aria-hidden
        />
      ) : null}
      {config.label}
    </Badge>
  );
}

export function StepStatusBadge({ status }: { status: StepStatus }) {
  return <ConfiguredBadge config={stepConfig[status]} />;
}

export function PermissionBadge({
  decision,
}: {
  decision: PermissionDecision;
}) {
  return <ConfiguredBadge config={permissionConfig[decision]} />;
}

export function RiskBadge({ level }: { level: RiskLevel }) {
  return <ConfiguredBadge config={riskConfig[level]} />;
}

export function WorkflowStatusBadge({ status }: { status: WorkflowStatus }) {
  return <ConfiguredBadge config={workflowConfig[status]} />;
}

/** Icon-only circle (used in timeline and plan graph). Provide a separate sr-only label for text. */
export function StepStatusIcon({
  status,
  className,
}: {
  status: StepStatus;
  className?: string;
}) {
  const c = stepConfig[status];
  const Icon = c.icon!;
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full',
        badgeVariants[c.variant],
        className,
      )}
    >
      <Icon className={cn('size-3.5', c.spin && 'animate-spin')} aria-hidden />
    </span>
  );
}
