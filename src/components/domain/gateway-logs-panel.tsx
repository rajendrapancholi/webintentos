'use client';

import { useState } from 'react';
import { RotateCw } from 'lucide-react';

import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';
import type { FailureExplanation } from '@/services/payments.service';

type Log = {
  id: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  code: string | null;
  message: string;
  createdAt: string;
};

type State =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'loaded'; logs: Log[]; explanation: FailureExplanation | null };

const levelVariant: Record<Log['level'], BadgeVariant> = {
  INFO: 'neutral',
  WARN: 'warning',
  ERROR: 'destructive',
};

/**
 * this API (/api/payments/[id]/logs)
 */
export function GatewayLogsPanel({ paymentId }: { paymentId: string }) {
  const [state, setState] = useState<State>({ phase: 'idle' });

  async function load() {
    setState({ phase: 'loading' });
    try {
      const res = await fetch(`/api/payments/${paymentId}/logs`, {
        cache: 'no-store',
      });
      const body = await res.json();
      if (!res.ok) {
        setState({
          phase: 'error',
          message: body.message ?? 'Could not fetch gateway logs.',
        });
        return;
      }
      setState({
        phase: 'loaded',
        logs: body.logs,
        explanation: body.explanation,
      });
    } catch {
      setState({
        phase: 'error',
        message: 'Network error while contacting the server.',
      });
    }
  }

  const loading = state.phase === 'loading';

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Gateway logs</CardTitle>
          <CardDescription>
            Fetched live from the payment gateway.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {state.phase === 'error' ? (
            <RotateCw className="size-3.5" aria-hidden />
          ) : null}
          {loading
            ? 'Fetching…'
            : state.phase === 'error'
              ? 'Retry'
              : state.phase === 'loaded'
                ? 'Refresh'
                : 'Fetch logs'}
        </Button>
      </CardHeader>

      <CardContent aria-live="polite">
        {state.phase === 'idle' ? (
          <p className="text-sm text-muted-foreground">
            Logs are not loaded yet.
          </p>
        ) : null}

        {state.phase === 'error' ? (
          <div className="rounded-lg bg-destructive-subtle p-3 text-sm text-destructive-subtle-foreground">
            <p className="font-medium">{state.message}</p>
            <p className="mt-1">
              The gateway is not responding. Retry, or use the local failure
              record above.
            </p>
          </div>
        ) : null}

        {state.phase === 'loaded' ? (
          <div className="flex flex-col gap-4">
            {state.explanation ? (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                <p className="font-medium">Why it failed</p>
                <p className="mt-1">{state.explanation.cause}</p>
                <p className="mt-1 text-muted-foreground">
                  Suggested next step: {state.explanation.suggestion}
                </p>
              </div>
            ) : null}

            <ol className="flex flex-col divide-y">
              {state.logs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
                >
                  <span className="tabular w-36 shrink-0 text-xs text-muted-foreground">
                    {formatDateTime(log.createdAt)}
                  </span>
                  <Badge variant={levelVariant[log.level]}>{log.level}</Badge>
                  {log.code ? (
                    <code className="text-xs text-muted-foreground">
                      {log.code}
                    </code>
                  ) : null}
                  <span className="min-w-0 flex-1">{log.message}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
