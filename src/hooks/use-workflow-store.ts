import { create } from 'zustand';

import type { WorkflowEvent } from '@/engine/executor/events';
import type { WorkflowDoc } from '@/engine/executor/types';
import type { Clarification } from '@/engine/intent/types';
import type { PlanVerdict } from '@/engine/permissions/guard';
import type { Decision, IntentKind, Plan, Role } from '@/engine/types';
import type { WorkflowStatus } from '@/types/db';
import { readSse } from '@/lib/sse-client';

import {
  emptyRun,
  reduceEvent,
  stepsFromPlan,
  viewFromWorkflow,
  type Phase,
  type RunView,
} from './workflow-reducer';

/**
 * Complete state of the workflow panel. Server events are collected here via the reducer, and on a step.ui event,
 * the browser is navigated: this is how an intent updates the actual app state.
 */
const STORAGE_KEY = 'webintentos.workflowId';

interface Handlers {
  navigate(url: string): void;
  refresh(): void;
  download(url: string): void;
}
let handlers: Handlers = {
  navigate: () => {},
  refresh: () => {},
  download: () => {},
};
/** WorkflowRuntime (the router component) connects this to next/navigation functions */
export const setHandlers = (h: Handlers) => {
  handlers = h;
};

interface IntentApiResponse {
  role: Role;
  status: string;
  message?: string;
  interpretation?: {
    source?: 'rules' | 'llm';
    confidence?: number;
    fallbackReason?: string;
    assumptions?: string[];
    kind?: IntentKind;
    clarifications?: Clarification[];
    suggestions?: string[];
  };
  plan?: Plan;
  verdict?: PlanVerdict;
  replannedFrom?: PlanVerdict;
  workflowId?: string;
}

export interface PanelState {
  phase: Phase;
  open: boolean;
  role: Role | null;
  text: string;
  answers: Record<string, unknown>;
  clarifications: Clarification[];
  message?: string;
  suggestions?: string[];
  error?: string;
  source?: 'rules' | 'llm';
  confidence?: number;
  fallbackReason?: string;
  assumptions: string[];
  kind?: IntentKind;
  workflowId?: string;
  actorRole?: Role;
  verdictDecision?: Decision;
  replannedNote?: string;
  run: RunView;

  setOpen(open: boolean): void;
  setRole(role: Role): void;
  loadRole(): Promise<void>;
  submit(text: string, answers?: Record<string, unknown>): Promise<void>;
  setAnswer(id: string, value: unknown): void;
  submitAnswers(): Promise<void>;
  run_(): Promise<void>;
  undo(): Promise<void>;
  decide(decision: 'approve' | 'reject'): Promise<void>;
  restore(id?: string): Promise<void>;
  reset(): void;
}

const initial = {
  phase: 'idle' as Phase,
  text: '',
  answers: {} as Record<string, unknown>,
  clarifications: [] as Clarification[],
  message: undefined,
  suggestions: undefined,
  error: undefined,
  source: undefined,
  confidence: undefined,
  fallbackReason: undefined,
  assumptions: [] as string[],
  kind: undefined,
  workflowId: undefined,
  actorRole: undefined,
  verdictDecision: undefined,
  replannedNote: undefined,
  run: emptyRun(),
};

const errMsg = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong';
const currentUrl = () =>
  typeof location === 'undefined'
    ? '/dashboard'
    : location.pathname + location.search;
const remember = (id?: string) => {
  if (typeof sessionStorage === 'undefined') return;
  if (id) sessionStorage.setItem(STORAGE_KEY, id);
  else sessionStorage.removeItem(STORAGE_KEY);
};

const describeReplan = (v: PlanVerdict) => {
  const denied = v.steps
    .filter((s) => s.decision === 'deny')
    .map((s) => s.action);
  return `Your role cannot do ${denied.join(', ')}, so I planned another route.`;
};

let pollTimer: ReturnType<typeof setInterval> | undefined;
let localRunActive = false;
const stopPolling = () => {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = undefined;
};

export const useWorkflowStore = create<PanelState>()((set, get) => {
  const startPolling = (id: string) => {
    stopPolling();
    pollTimer = setInterval(() => {
      if (!localRunActive) void get().restore(id);
    }, 2000);
  };

  const handleEvent = (ev: WorkflowEvent) => {
    if (ev.type === 'step.ui') {
      if (ev.effect.type === 'navigate') handlers.navigate(ev.effect.url);
      else handlers.download(ev.effect.url);
    }
    set((s) => ({ run: reduceEvent(s.run, ev) }));

    // Data badla hai to ab khuli hui page ko dobara fetch karao
    if (ev.type === 'step.verified') {
      if (get().run.steps.find((s) => s.index === ev.index)?.mutates)
        handlers.refresh();
    }
    if (
      ev.type === 'step.rolled_back' ||
      ev.type === 'workflow.completed' ||
      ev.type === 'workflow.rolled_back'
    )
      handlers.refresh();
  };

  /** Run / undo ka SSE stream padhta hai. Beech mein connection toote to server par workflow chalta rehta hai, isliye DB se sync karte hain. */
  const stream = async (url: string) => {
    localRunActive = true;
    set({
      phase: 'running',
      error: undefined,
      run: { ...get().run, outcome: undefined },
    });
    try {
      const res = await fetch(url, { method: 'POST' });
      if (!res.ok) throw new Error(`The server answered ${res.status}`);
      await readSse(res, ({ event, data }) => {
        if (event === 'error')
          set({
            error:
              (data as { message?: string }).message ??
              'The workflow stream failed',
          });
        else handleEvent(data as WorkflowEvent);
      });
    } catch (e) {
      set({
        error: `Lost the live connection (${errMsg(e)}). The workflow keeps running on the server.`,
      });
      localRunActive = false;
      setTimeout(() => void get().restore(), 1500);
      return;
    }
    localRunActive = false;
    const outcome = get().run.outcome;
    // "rejected" = never started (pending approval, wrong caller, etc.): fetch the actual state from the DB
    if (!outcome || outcome.type === 'rejected') await get().restore();
    else set({ phase: 'finished' });
  };

  return {
    ...initial,
    open: false,
    role: null,

    setOpen: (open) => set({ open }),
    setRole: (role) => set({ role }),

    loadRole: async () => {
      try {
        const res = await fetch('/api/session', { cache: 'no-store' });
        if (res.ok) set({ role: ((await res.json()) as { role: Role }).role });
      } catch {
        /* Role will be retried later */
      }
    },

    submit: async (text, answers) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      stopPolling();
      set({
        phase: 'interpreting',
        open: true,
        text: trimmed,
        message: undefined,
        suggestions: undefined,
        error: undefined,
        clarifications: [],
        ...(answers
          ? {}
          : {
              answers: {},
              assumptions: [],
              run: emptyRun(),
              workflowId: undefined,
              verdictDecision: undefined,
              replannedNote: undefined,
              kind: undefined,
            }),
      });

      try {
        const res = await fetch('/api/intent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text: trimmed,
            currentUrl: currentUrl(),
            answers,
          }),
        });
        const data = (await res.json()) as IntentApiResponse & {
          error?: string;
        };
        if (!res.ok)
          throw new Error(data.message ?? data.error ?? 'The request failed');

        const i = data.interpretation ?? {};
        const meta = {
          source: i.source,
          confidence: i.confidence,
          fallbackReason: i.fallbackReason,
          assumptions: i.assumptions ?? [],
          kind: i.kind,
          actorRole: data.role,
          role: data.role,
        };

        if (data.status === 'needs_clarification') {
          set({
            ...meta,
            phase: 'clarifying',
            clarifications: i.clarifications ?? [],
            message: data.message,
          });
          return;
        }
        if (!data.plan || data.plan.steps.length === 0) {
          set({
            ...meta,
            phase: 'message',
            message: data.message,
            suggestions: i.suggestions,
          });
          return;
        }

        remember(data.workflowId);
        set({
          ...meta,
          workflowId: data.workflowId,
          verdictDecision: data.verdict?.decision,
          replannedNote: data.replannedFrom
            ? describeReplan(data.replannedFrom)
            : undefined,
          message: data.message,
          run: { steps: stepsFromPlan(data.plan, data.verdict), replans: [] },
          phase:
            data.status === 'denied'
              ? 'denied'
              : data.status === 'needs_approval'
                ? 'awaiting_approval'
                : data.status === 'ready'
                  ? 'planned'
                  : 'message',
        });

        if (data.status === 'needs_approval' && data.workflowId)
          startPolling(data.workflowId);
        // Read-only plans run immediately. Plans that make changes ask for confirmation first.
        if (data.status === 'ready' && !data.plan.steps.some((s) => s.mutates))
          await get().run_();
      } catch (e) {
        set({ phase: 'message', message: errMsg(e), suggestions: undefined });
      }
    },

    setAnswer: (id, value) =>
      set((s) => ({ answers: { ...s.answers, [id]: value } })),
    submitAnswers: async () => get().submit(get().text, get().answers),

    run_: async () => {
      const id = get().workflowId;
      if (!id || get().phase === 'running') return;
      stopPolling();
      await stream(`/api/workflows/${id}/execute`);
    },

    undo: async () => {
      const id = get().workflowId;
      if (!id || get().phase === 'running') return;
      await stream(`/api/workflows/${id}/rollback`);
    },

    decide: async (decision) => {
      const id = get().workflowId;
      if (!id) return;
      set({ error: undefined });
      try {
        const res = await fetch(`/api/workflows/${id}/approve`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision }),
        });
        if (!res.ok)
          throw new Error(
            ((await res.json()) as { message?: string }).message ??
              'Could not record the decision',
          );
        await get().restore(id);
      } catch (e) {
        set({ error: errMsg(e) });
      }
    },

    restore: async (idArg) => {
      const id =
        idArg ??
        get().workflowId ??
        (typeof sessionStorage !== 'undefined'
          ? (sessionStorage.getItem(STORAGE_KEY) ?? undefined)
          : undefined);
      if (!id) return;
      try {
        const res = await fetch(`/api/workflows/${id}`, { cache: 'no-store' });
        if (!res.ok) {
          remember(undefined);
          return;
        }
        const { workflow } = (await res.json()) as {
          workflow: {
            status: WorkflowStatus;
            actorRole: Role;
            doc: WorkflowDoc;
          };
        };
        const { doc } = workflow;
        const v = viewFromWorkflow(workflow.status, doc);
        set({
          workflowId: id,
          phase: v.phase,
          run: v.run,
          text: doc.text,
          kind: doc.kind,
          assumptions: doc.assumptions,
          source: doc.source,
          actorRole: workflow.actorRole,
          verdictDecision: doc.verdict.decision,
          replannedNote: doc.replannedFrom
            ? describeReplan(doc.replannedFrom)
            : undefined,
          message: undefined,
          clarifications: [],
        });
        if (v.phase === 'awaiting_approval' || v.phase === 'running')
          startPolling(id);
        else stopPolling();
      } catch {
        /* Network blip: will recover on the next poll */
      }
    },

    reset: () => {
      stopPolling();
      remember(undefined);
      set({ ...initial });
    },
  };
});

/** Can the current role run this workflow? (original requester or admin) */
export const canRun = (s: Pick<PanelState, 'role' | 'actorRole'>) =>
  s.role === 'ADMIN' || (s.role !== null && s.role === s.actorRole);
