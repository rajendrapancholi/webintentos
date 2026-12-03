'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { setHandlers, useWorkflowStore } from '@/hooks/use-workflow-store';

export function WorkflowRuntime() {
  const router = useRouter();

  useEffect(() => {
    setHandlers({
      navigate: (url) => router.push(url),
      refresh: () => router.refresh(),
      download: (url) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
    });
    const { loadRole, restore } = useWorkflowStore.getState();
    void loadRole();
    void restore();
  }, [router]);

  return null;
}
