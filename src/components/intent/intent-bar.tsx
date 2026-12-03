'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, LoaderCircle, Target } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useWorkflowStore } from '@/hooks/use-workflow-store';

export function IntentBar() {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const phase = useWorkflowStore((s) => s.phase);
  const submit = useWorkflowStore((s) => s.submit);
  const busy = phase === 'interpreting' || phase === 'running';

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setText('');
    void submit(value);
  }

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      className="intent-ring flex h-10 w-full max-w-2xl items-center gap-2 rounded-xl border border-input bg-card pl-3 pr-1 shadow-xs"
    >
      <Target className="size-4 shrink-0 text-primary" aria-hidden />

      <label htmlFor="intent-input" className="sr-only">
        Describe your goal
      </label>
      <input
        id="intent-input"
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        maxLength={500}
        placeholder="What do you want to get done? e.g. Compare these three products"
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />

      <kbd className="hidden shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
        Ctrl K
      </kbd>

      <Button
        type="submit"
        size="icon-sm"
        disabled={!text.trim() || busy}
        aria-label={busy ? 'Working' : 'Run this goal'}
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
        ) : (
          <ArrowUp className="size-4" aria-hidden />
        )}
      </Button>
    </form>
  );
}
