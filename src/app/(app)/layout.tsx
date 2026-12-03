// src/app/(app)/layout.tsx
import { AppSidebar, MobileNav } from '@/components/shell/app-sidebar';
import { Topbar } from '@/components/shell/topbar';
import { WorkflowPanel } from '@/components/workflow/workflow-panel';
import { WorkflowRuntime } from '@/components/workflow/workflow-runtime';
import { ClarificationDialog } from '@/components/intent/clarification-dialog';

export default function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <AppSidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <MobileNav />

        <div className="flex min-h-0 flex-1">
          <main id="main" className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6">
            {children}
          </main>

          <WorkflowPanel />
        </div>
      </div>

      <WorkflowRuntime />
      <ClarificationDialog />
    </div>
  );
}
