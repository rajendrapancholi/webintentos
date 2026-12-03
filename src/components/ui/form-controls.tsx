import * as React from 'react';

import { cn } from '@/lib/utils';

const control =
  'h-9 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive';

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      className={cn('text-sm font-medium leading-none', className)}
      {...props}
    />
  );
}

export function Input({
  className,
  type = 'text',
  ...props
}: React.ComponentProps<'input'>) {
  return <input type={type} className={cn(control, className)} {...props} />;
}

export function Select({
  className,
  ...props
}: React.ComponentProps<'select'>) {
  return <select className={cn(control, 'pr-8', className)} {...props} />;
}
