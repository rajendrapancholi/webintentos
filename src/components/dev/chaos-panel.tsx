'use client';

import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

const MODES = [
  { value: 'off', label: 'Off', detail: 'The gateway works normally.' },
  {
    value: 'timeout_once',
    label: 'Timeout once',
    detail: 'The next gateway call times out, the retry works. Shows a retry.',
  },
  {
    value: 'timeout_always',
    label: 'Gateway down',
    detail: 'Every gateway call times out. Shows an alternate route.',
  },
  {
    value: 'decline_refund',
    label: 'Decline refunds',
    detail: 'Refunds are declined. Shows a rollback.',
  },
] as const;

/** Injects gateway failures for resilience demos. Controlled via NEXT_PUBLIC_ENABLE_CHAOS. */
export function ChaosPanel() {
  if (process.env.NEXT_PUBLIC_ENABLE_CHAOS !== 'true') {
    return null;
  }
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<string>('off');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await fetch('/api/chaos', { cache: 'no-store' });
      if (res.ok) setMode(((await res.json()) as { mode: string }).mode);
    } catch {
      /* ignore */
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function choose(next: string) {
    setBusy(true);
    const res = await fetch('/api/chaos', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: next }),
    });
    if (res.ok) setMode(next);
    setBusy(false);
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={
          mode === 'off'
            ? 'Failure injection (off)'
            : `Failure injection (${mode})`
        }
        onClick={() => {
          void load();
          setOpen(true);
        }}
        className="relative"
      >
        <Zap className="size-4" aria-hidden />
        {mode !== 'off' ? (
          <span
            className="absolute right-1.5 top-1.5 size-2 rounded-full bg-warning"
            aria-hidden
          />
        ) : null}
      </Button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Failure injection"
        description="Break the fake payment gateway to see how workflows recover. For demos only."
      >
        <fieldset className="flex flex-col gap-1.5" disabled={busy}>
          <legend className="sr-only">Gateway behaviour</legend>
          {MODES.map((m) => (
            <label
              key={m.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors hover:bg-accent/50 has-[:checked]:border-primary has-[:checked]:bg-accent"
            >
              <input
                type="radio"
                name="chaos"
                value={m.value}
                checked={mode === m.value}
                onChange={() => void choose(m.value)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                <span className="block text-sm font-medium">{m.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {m.detail}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </Dialog>
    </>
  );
}
