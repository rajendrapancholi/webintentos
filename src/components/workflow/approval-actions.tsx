'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

export function ApprovalActions({
  workflowId,
  isAdmin,
}: {
  workflowId: string;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function decide(decision: 'approve' | 'reject') {
    setBusy(true);
    setError(undefined);
    const res = await fetch(`/api/workflows/${workflowId}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    if (!res.ok)
      setError(
        ((await res.json()) as { message?: string }).message ??
          'Could not record the decision',
      );
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!isAdmin || busy}
          onClick={() => void decide('approve')}
        >
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!isAdmin || busy}
          onClick={() => void decide('reject')}
        >
          Reject
        </Button>
      </div>
      {!isAdmin ? (
        <p className="text-xs text-muted-foreground">
          Switch to Admin to decide.
        </p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
