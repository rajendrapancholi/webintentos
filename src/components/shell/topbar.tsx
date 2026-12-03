'use client';

import { PanelRight, Workflow } from 'lucide-react';

import { ChaosPanel } from '@/components/dev/chaos-panel';
import { RoleSwitcher } from '@/components/dev/role-switcher';
import { IntentBar } from '@/components/intent/intent-bar';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { Button } from '@/components/ui/button';
import { useWorkflowStore } from '@/hooks/use-workflow-store';

export function Topbar() {
  const setOpen = useWorkflowStore((s) => s.setOpen);
  const active = useWorkflowStore((s) => s.phase !== 'idle');

  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b bg-background px-3 py-2 sm:px-4 md:h-(--header-height) md:flex-nowrap md:gap-3 md:py-0">
      <div className="flex items-center gap-2 md:hidden">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Workflow className="size-4" aria-hidden />
        </span>
        <span className="text-sm font-semibold tracking-tight">
          WebIntentOS
        </span>
      </div>

      <div className="order-last flex w-full justify-center md:order-0 md:w-auto md:min-w-0 md:flex-1">
        <IntentBar />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
        <Button
          variant="ghost"
          size="icon"
          className="relative xl:hidden"
          aria-label="Open workflow panel"
          onClick={() => setOpen(true)}
        >
          <PanelRight className="size-4" aria-hidden />
          {active ? (
            <span
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary"
              aria-hidden
            />
          ) : null}
        </Button>
        <ChaosPanel />
        <RoleSwitcher />
        <ThemeToggle />
      </div>
    </header>
  );
}
