import type { z } from 'zod';

import type {
  ActionContext,
  ActionResult,
  Entities,
  Facts,
  Permission,
  Risk,
  VerifyResult,
} from '@/engine/types';

/**
 * Every capability of the app is registered once here.
 * The LLM can only build plans using these names and cannot invent new actions.
 * Methods use method-syntax so actions with different params can coexist in one registry.
 */
export interface ActionDef<S extends z.ZodType = z.ZodType> {
  name: string; // "payments.refund"
  description: string;
  params: S;
  requires: Permission[];
  risk: Risk;
  mutates: boolean;
  /** If the primary action fails, recovery tries this. Not used during normal planning. */
  fallbackFor?: string;

  label(p: z.output<S>): string;
  /** Extracts params from resolved entities. null = this action is not applicable for this request. */
  bind(entities: Entities): z.input<S> | null;
  /** Which facts must be true before running */
  pre(p: z.output<S>): Facts;
  /** Which facts are set after running */
  eff(p: z.output<S>): Facts;

  run(ctx: ActionContext, p: z.output<S>): Promise<ActionResult>;
  /** Verifies by reading the actual DB state. "API returned 200" is not considered verification. */
  verify(
    ctx: ActionContext,
    p: z.output<S>,
    result: ActionResult,
  ): Promise<VerifyResult>;
  /** Used for rollback. Required for mutating actions. */
  compensate?(
    ctx: ActionContext,
    p: z.output<S>,
    result: ActionResult,
  ): Promise<void>;
}

export type AnyAction = ActionDef<z.ZodType>;

export const defineAction = <S extends z.ZodType>(
  def: ActionDef<S>,
): ActionDef<S> => def;

export class ActionRegistry {
  private readonly byName = new Map<string, AnyAction>();
  private readonly order = new Map<string, number>();

  constructor(defs: AnyAction[]) {
    defs.forEach((d, i) => {
      if (this.byName.has(d.name))
        throw new Error(`Duplicate action: ${d.name}`);
      if (d.mutates && !d.compensate)
        throw new Error(`Mutating action ${d.name} needs compensate()`);
      this.byName.set(d.name, d);
      this.order.set(d.name, i);
    });
  }

  get(name: string) {
    return this.byName.get(name);
  }
  has(name: string) {
    return this.byName.has(name);
  }
  list() {
    return [...this.byName.values()];
  }
  indexOf(name: string) {
    return this.order.get(name) ?? Number.MAX_SAFE_INTEGER;
  }
}
