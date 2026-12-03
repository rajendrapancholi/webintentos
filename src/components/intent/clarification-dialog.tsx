'use client';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useWorkflowStore } from '@/hooks/use-workflow-store';

type ClarificationOption = { value: string; label: string; detail?: string };
type Clarification = {
  id: string;
  type: 'single' | 'multi';
  question: string;
  options: ClarificationOption[];
  min?: number;
  max?: number;
};

export function ClarificationDialog() {
  const phase = useWorkflowStore((s) => s.phase);
  const clarifications: Clarification[] = useWorkflowStore(
    (s) => s.clarifications,
  );
  const answers = useWorkflowStore((s) => s.answers);
  const setAnswer = useWorkflowStore((s) => s.setAnswer);
  const submitAnswers = useWorkflowStore((s) => s.submitAnswers);
  const reset = useWorkflowStore((s) => s.reset);

  const valid = clarifications.every((c) => {
    const v = answers[c.id];
    return c.type === 'single'
      ? typeof v === 'string' && v !== ''
      : Array.isArray(v) &&
          v.length >= (c.min ?? 1) &&
          v.length <= (c.max ?? 99);
  });

  return (
    <Dialog
      open={phase === 'clarifying'}
      onOpenChange={(open) => {
        if (!open && useWorkflowStore.getState().phase === 'clarifying')
          reset();
      }}
      title="I need a bit more detail"
      description="So I act on the right thing instead of guessing."
      footer={
        <>
          <Button variant="ghost" onClick={reset}>
            Cancel
          </Button>
          <Button disabled={!valid} onClick={() => void submitAnswers()}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {clarifications.map((c) => {
          const selected =
            c.type === 'multi'
              ? ((answers[c.id] as string[] | undefined) ?? [])
              : [];
          return (
            <fieldset key={c.id} className="min-w-0">
              <legend className="mb-2 text-sm font-medium">{c.question}</legend>
              {c.type === 'multi' ? (
                <p className="mb-2 text-xs text-muted-foreground">
                  Pick {c.min ?? 1} to {c.max ?? c.options.length}.
                </p>
              ) : null}
              <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
                {c.options.map((o) => {
                  const checked =
                    c.type === 'single'
                      ? answers[c.id] === o.value
                      : selected.includes(o.value);
                  const atMax =
                    c.type === 'multi' &&
                    !checked &&
                    selected.length >= (c.max ?? 99);
                  return (
                    <label
                      key={o.value}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors hover:bg-accent/50 has-[:checked]:border-primary has-[:checked]:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
                    >
                      <input
                        type={c.type === 'single' ? 'radio' : 'checkbox'}
                        name={c.id}
                        value={o.value}
                        checked={checked}
                        disabled={atMax}
                        onChange={() =>
                          setAnswer(
                            c.id,
                            c.type === 'single'
                              ? o.value
                              : checked
                                ? selected.filter((v) => v !== o.value)
                                : [...selected, o.value],
                          )
                        }
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">
                          {o.label}
                        </span>
                        {o.detail ? (
                          <span className="block text-xs text-muted-foreground">
                            {o.detail}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
    </Dialog>
  );
}
