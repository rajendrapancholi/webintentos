// src/components/workflow/result-card.tsx
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { RunView } from '@/hooks/workflow-reducer';

interface Explanation {
  source: 'gateway_logs' | 'local_record';
  code: string;
  cause: string;
  suggestion: string;
  evidence: string[];
}

const isExplanation = (d: unknown): d is Explanation =>
  typeof d === 'object' &&
  d !== null &&
  typeof (d as Explanation).cause === 'string' &&
  typeof (d as Explanation).suggestion === 'string';

/** Workflow ka asli jawab: wajah ya download. Kya badla, wo timeline ke diff mein dikhta hai. */
export function ResultCard({ run }: { run: RunView }) {
  if (run.outcome?.type !== 'completed') return null;

  const explanation = run.steps
    .map((s) => s.data)
    .filter(isExplanation)
    .at(-1);
  const download = run.steps.find((s) => s.ui?.startsWith('Download'));

  if (!explanation && !download) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{explanation ? 'Why it failed' : 'Done'}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-3 text-sm">
        {explanation ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                {explanation.code}
              </code>
              {explanation.source === 'local_record' ? (
                <Badge variant="warning">From local record</Badge>
              ) : (
                <Badge variant="success">From gateway logs</Badge>
              )}
            </div>
            <p>{explanation.cause}</p>
            <p className="text-muted-foreground">
              Suggested next step: {explanation.suggestion}
            </p>
            {explanation.source === 'local_record' ? (
              <p className="text-xs text-muted-foreground">
                The gateway did not answer, so this comes from our own record
                and has less detail.
              </p>
            ) : null}
            {explanation.evidence.length ? (
              <ul className="list-disc pl-5 text-xs text-muted-foreground">
                {explanation.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}

        {download ? <p>Your CSV download has started.</p> : null}
      </CardContent>
    </Card>
  );
}
