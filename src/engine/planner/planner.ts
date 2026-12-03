import { registry as defaultRegistry } from '@/engine/registry';
import type { ActionRegistry, AnyAction } from '@/engine/registry/registry';
import { holds, normalize } from '@/engine/state/facts';
import type {
  Entities,
  Facts,
  IntentKind,
  Plan,
  PlanStep,
  Risk,
} from '@/engine/types';
import { goalFor } from './goals';

export interface PlanOptions {
  /** Exclude these actions from the plan (e.g., if permission was denied) */
  excludeActions?: string[];
  /** Allow fallback actions (fallbackFor) as well. Disabled during normal planning. */
  allowFallbacks?: boolean;
  maxSteps?: number;
}

export type PlanResult =
  | { ok: true; plan: Plan }
  | {
      ok: false;
      reason: 'missing_entities';
      missing: string[];
      message: string;
    }
  | {
      ok: false;
      reason: 'no_path' | 'search_limit';
      unmet: string[];
      message: string;
    };

const RISK_RANK: Record<Risk, number> = { low: 0, medium: 1, high: 2 };
const MAX_STATES = 20_000;

interface Instance {
  action: AnyAction;
  params: Record<string, unknown>;
  pre: Facts;
  eff: Facts;
}

const keyOf = (facts: Facts) =>
  Object.entries(normalize(facts))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join(';');

/** Binds registry actions to this request's entities to create concrete instances. */
function instantiate(
  reg: ActionRegistry,
  entities: Entities,
  options: PlanOptions,
): Instance[] {
  const excluded = new Set(options.excludeActions ?? []);
  const out: Instance[] = [];

  for (const action of reg.list()) {
    if (excluded.has(action.name)) continue;
    if (action.fallbackFor && !options.allowFallbacks) continue;

    const raw = action.bind(entities);
    if (raw === null) continue;
    const parsed = action.params.safeParse(raw);
    if (!parsed.success) continue;

    out.push({
      action,
      params: parsed.data as Record<string, unknown>,
      pre: action.pre(parsed.data),
      eff: action.eff(parsed.data),
    });
  }

  // Tie-breaker: lower-risk actions first, then registry order. BFS expands in this order.
  return out.sort(
    (a, b) =>
      RISK_RANK[a.action.risk] - RISK_RANK[b.action.risk] ||
      reg.indexOf(a.action.name) - reg.indexOf(b.action.name),
  );
}

function toStep(inst: Instance, index: number): PlanStep {
  const a = inst.action;
  return {
    index,
    action: a.name,
    label: a.label(inst.params),
    params: inst.params,
    risk: a.risk,
    mutates: a.mutates,
    requires: a.requires,
    pre: inst.pre,
    eff: inst.eff,
    fallbackFor: a.fallbackFor,
  };
}

/**
 * Shortest valid path from the current app state to the goal (BFS).
 * Never trusts an LLM-generated order: the path is derived strictly from preconditions and effects.
 */
export function planWorkflow(
  input: {
    kind: IntentKind;
    entities: Entities;
    current: Facts;
    options?: PlanOptions;
  },
  reg: ActionRegistry = defaultRegistry,
): PlanResult {
  const options = input.options ?? {};
  const g = goalFor(input.kind, input.entities);
  if (!g.ok) {
    return {
      ok: false,
      reason: 'missing_entities',
      missing: g.missing,
      message: `I still need: ${g.missing.join(', ')}`,
    };
  }

  const start = normalize(input.current);
  const base = {
    kind: input.kind,
    entities: input.entities,
    startFacts: start,
    goal: g.goal,
  };

  if (holds(start, g.goal))
    return { ok: true, plan: { ...base, steps: [], alreadySatisfied: true } };

  const instances = instantiate(reg, input.entities, options);
  const maxSteps = options.maxSteps ?? 6;
  const queue: { facts: Facts; path: Instance[] }[] = [
    { facts: start, path: [] },
  ];
  const seen = new Set([keyOf(start)]);
  const unmet = Object.keys(g.goal).filter(
    (k) => (start[k] ?? '') !== g.goal[k],
  );

  while (queue.length) {
    const node = queue.shift()!;
    if (node.path.length >= maxSteps) continue;

    for (const inst of instances) {
      if (!holds(node.facts, inst.pre) || holds(node.facts, inst.eff)) continue; // Not runnable or a no-op

      const next = { ...node.facts, ...inst.eff };
      const k = keyOf(next);
      if (seen.has(k)) continue;
      seen.add(k);

      const path = [...node.path, inst];
      if (holds(next, g.goal)) {
        return {
          ok: true,
          plan: { ...base, steps: path.map(toStep), alreadySatisfied: false },
        };
      }
      if (seen.size > MAX_STATES) {
        return {
          ok: false,
          reason: 'search_limit',
          unmet,
          message: 'The search space was too large',
        };
      }
      queue.push({ facts: next, path });
    }
  }

  return {
    ok: false,
    reason: 'no_path',
    unmet,
    message: `No sequence of available actions reaches the goal (unmet: ${unmet.join(', ')})`,
  };
}
