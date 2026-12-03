import * as React from 'react';

import { cn } from '@/lib/utils';

export const badgeVariants = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-accent text-accent-foreground',
  success: 'bg-success-subtle text-success-subtle-foreground',
  warning: 'bg-warning-subtle text-warning-subtle-foreground',
  info: 'bg-info-subtle text-info-subtle-foreground',
  destructive: 'bg-destructive-subtle text-destructive-subtle-foreground',
  approval: 'bg-approval-subtle text-approval-subtle-foreground',
} as const;

export type BadgeVariant = keyof typeof badgeVariants;

export function Badge({
  variant = 'neutral',
  className,
  ...props
}: React.ComponentProps<'span'> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium',
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}
