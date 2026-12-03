import { createHash } from 'node:crypto';

import type { Role } from '@/engine/types';
import { db } from '@/lib/db';

/**
 * Append-only audit trail. Only this module writes to the AuditEvent table,
 * and it only supports inserts (no update or delete functions).
 *
 * Tamper-evident: events in each workflow form a hash chain, where every event stores the previous event's hash.
 * If any middle event is modified or deleted, verifyAuditChain() will detect it.
 * Limitation: the chain alone cannot detect if the very last event(s) are silently deleted.
 */

export interface AuditInput {
  workflowId?: string | null;
  type: string;
  actor: { id?: string; role: Role };
  payload?: Record<string, unknown>;
}

interface Chain {
  seq: number;
  prev: string | null;
  hash: string;
}

const canonical = (v: unknown): string =>
  v === null || typeof v !== 'object'
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map(canonical).join(',')}]`
      : `{${Object.keys(v)
          .sort()
          .map(
            (k) =>
              `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`,
          )
          .join(',')}}`;

const hashOf = (e: {
  prev: string | null;
  seq: number;
  type: string;
  actorRole: string;
  actorId: string | null;
  payload: unknown;
  createdAt: string;
}) => createHash('sha256').update(canonical(e)).digest('hex');

function split(payload: unknown): {
  body: Record<string, unknown>;
  chain: Chain | null;
} {
  const { _chain, ...body } = (payload ?? {}) as Record<string, unknown>;
  return { body, chain: (_chain as Chain | undefined) ?? null };
}

export async function recordAudit(input: AuditInput) {
  const payload = JSON.parse(JSON.stringify(input.payload ?? {})) as Record<
    string,
    unknown
  >;
  const createdAt = new Date();

  let seq = 0;
  let prev: string | null = null;
  if (input.workflowId) {
    const recent = await db.orm.public.AuditEvent.where({
      workflowId: input.workflowId,
    })
      .orderBy((e) => e.createdAt.desc())
      .limit(5)
      .all();

    const last = recent
      .map((r) => split(r.payload).chain)
      .filter((c): c is Chain => c !== null)
      .sort((a, b) => b.seq - a.seq)[0];
    seq = (last?.seq ?? 0) + 1;
    prev = last?.hash ?? null;
  }

  const hash = hashOf({
    prev,
    seq,
    type: input.type,
    actorRole: input.actor.role,
    actorId: input.actor.id ?? null,
    payload,
    createdAt: createdAt.toISOString(),
  });

  return db.orm.public.AuditEvent.create({
    workflowId: input.workflowId ?? null,
    type: input.type,
    actorId: input.actor.id ?? null,
    actorRole: input.actor.role,
    payload: { ...payload, _chain: { seq, prev, hash } },
    createdAt,
  });
}

export async function listAudit(
  filter: { workflowId?: string; type?: string; limit?: number } = {},
) {
  let query = db.orm.public.AuditEvent;
  if (filter.workflowId) {
    query = query.where({ workflowId: filter.workflowId }) as typeof query;
  }
  if (filter.type) {
    query = query.where({ type: filter.type }) as typeof query;
  }

  return query
    .orderBy((e) => e.createdAt.desc())
    .limit(Math.min(filter.limit ?? 100, 500))
    .all();
}

export type ChainCheck =
  | { ok: true; checked: number }
  | { ok: false; checked: number; seq: number; reason: string };

/** Ek workflow ke saare events ko dobara hash karke chain check karta hai. */
export async function verifyAuditChain(
  workflowId: string,
): Promise<ChainCheck> {
  const rows = await db.orm.public.AuditEvent.where({ workflowId }).all();

  const events = rows
    .map((r) => ({ row: r, ...split(r.payload) }))
    .sort((a, b) => (a.chain?.seq ?? 0) - (b.chain?.seq ?? 0));

  let prevHash: string | null = null;
  for (const [i, e] of events.entries()) {
    const expectedSeq = i + 1;
    if (!e.chain)
      return {
        ok: false,
        checked: i,
        seq: expectedSeq,
        reason: 'Event has no chain data',
      };
    if (e.chain.seq !== expectedSeq)
      return {
        ok: false,
        checked: i,
        seq: expectedSeq,
        reason: 'An event is missing',
      };
    if (e.chain.prev !== prevHash)
      return {
        ok: false,
        checked: i,
        seq: e.chain.seq,
        reason: 'Link to the previous event is broken',
      };

    const recomputed = hashOf({
      prev: e.chain.prev,
      seq: e.chain.seq,
      type: e.row.type,
      actorRole: e.row.actorRole,
      actorId: e.row.actorId,
      payload: e.body,
      createdAt: e.row.createdAt.toISOString(),
    });
    if (recomputed !== e.chain.hash)
      return {
        ok: false,
        checked: i,
        seq: e.chain.seq,
        reason: 'Event content was changed',
      };
    prevHash = e.chain.hash;
  }
  return { ok: true, checked: events.length };
}
