import { afterAll, describe, expect, it } from 'vitest';

import { listAudit, verifyAuditChain } from '@/engine/audit/audit-log';
import { recoverStaleWorkflows } from '@/engine/executor/recover';
import { registerWorkflow } from '@/engine/executor/register';
import type { WorkflowDoc } from '@/engine/executor/types';
import { interpretIntent } from '@/engine/intent/interpreter';
import { prepareWorkflow } from '@/engine/pipeline';
import { registry } from '@/engine/registry';
import { db } from '@/lib/db';
import { getOrderByNumber } from '@/services/orders.service';
import { getWorkflow } from '@/services/workflows.service';

const hasDb = Boolean(process.env.DATABASE_URL);
const created: string[] = [];
const ADMIN = { role: 'ADMIN' as const };

async function interruptedCancel(ageMs: number) {
  const text = 'Cancel order ORD-2044';
  const i = await interpretIntent(
    { text, currentUrl: '/dashboard' },
    { llm: null },
  );
  if (i.status !== 'resolved') throw new Error('setup');
  const prepared = prepareWorkflow({
    kind: i.kind,
    entities: i.entities,
    currentUrl: '/dashboard',
    role: 'ADMIN',
  });
  const stored = await registerWorkflow({
    actor: ADMIN,
    text,
    currentUrl: '/dashboard',
    interpretation: i,
    prepared,
  });
  if (!stored) throw new Error('setup');
  created.push(stored.workflowId);

  const action = registry.get('orders.cancel')!;
  const params = { orderNumber: 'ORD-2044' };
  const ctx = { actor: ADMIN, workflowId: stored.workflowId, memory: {} };
  const result = await action.run(ctx, action.params.parse(params));

  const wf = (await getWorkflow(stored.workflowId))!;
  const doc: WorkflowDoc = {
    ...wf.doc,
    steps: [
      {
        index: 0,
        action: 'orders.cancel',
        label: 'Cancel order ORD-2044',
        params,
        mutates: true,
        status: 'verified',
        attempts: 1,
        result,
      },
    ],
  };

  await db.orm.public.Workflow.where({ id: stored.workflowId }).update({
    status: 'RUNNING',
    plan: doc as never,
    updatedAt: new Date(Date.now() - ageMs),
  });

  return stored.workflowId;
}

describe.skipIf(!hasDb)('recovery of interrupted workflows', () => {
  afterAll(async () => {
    if (created.length > 0) {
      await db.orm.public.AuditEvent.where((e) =>
        e.workflowId.in(created),
      ).delete();
      await db.orm.public.Workflow.where((w) => w.id.in(created)).delete();
    }
    await db.orm.public.Order.where({ number: 'ORD-2044' }).update({
      status: 'PAID',
    });
  });

  it('undoes what an interrupted run had already changed, and records it', async () => {
    const id = await interruptedCancel(10 * 60_000);
    expect((await getOrderByNumber('ORD-2044'))?.status).toBe('CANCELLED');

    expect(
      await recoverStaleWorkflows({ olderThanMs: 60_000 }),
    ).toBeGreaterThanOrEqual(1);

    expect((await getOrderByNumber('ORD-2044'))?.status).toBe('PAID');
    const wf = (await getWorkflow(id))!;
    expect(wf.status).toBe('ROLLED_BACK');
    expect(wf.doc.error).toContain('Interrupted');
    expect(wf.doc.steps[0].status).toBe('rolled_back');

    const types = (await listAudit({ workflowId: id, limit: 100 })).map(
      (e) => e.type,
    );
    expect(types).toEqual(
      expect.arrayContaining([
        'rollback.started',
        'step.rolled_back',
        'workflow.failed',
      ]),
    );
    expect(await verifyAuditChain(id)).toMatchObject({ ok: true });
  });

  it('leaves a run that is still making progress alone', async () => {
    const id = await interruptedCancel(5_000);
    await recoverStaleWorkflows({ olderThanMs: 60_000 });
    expect((await getWorkflow(id))!.status).toBe('RUNNING');
    expect((await getOrderByNumber('ORD-2044'))?.status).toBe('CANCELLED');
    // saaf karo
    await recoverStaleWorkflows({ olderThanMs: 0 });
    expect((await getOrderByNumber('ORD-2044'))?.status).toBe('PAID');
  });

  it('two simultaneous recoveries undo it only once', async () => {
    const id = await interruptedCancel(10 * 60_000);
    const [a, b] = await Promise.all([
      recoverStaleWorkflows({ olderThanMs: 60_000 }),
      recoverStaleWorkflows({ olderThanMs: 60_000 }),
    ]);
    expect(a + b).toBe(1);
    const undone = (
      await listAudit({ workflowId: id, type: 'step.rolled_back' })
    ).length;
    expect(undone).toBe(1);
  });
});
