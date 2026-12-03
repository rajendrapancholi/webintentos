import { db } from '@/lib/db';

const orm = db.orm.public;

export type ChaosMode =
  'off' | 'timeout_once' | 'timeout_always' | 'decline_refund';

export const CHAOS_MODES: ChaosMode[] = [
  'off',
  'timeout_once',
  'timeout_always',
  'decline_refund',
];
const CHAOS_KEY = 'chaos.gateway';
const LATENCY_MS = Number(process.env.GATEWAY_LATENCY_MS ?? 400);
const TIMEOUT_MS = Number(process.env.GATEWAY_TIMEOUT_MS ?? 1500);

export class GatewayTimeoutError extends Error {
  readonly code = 'GATEWAY_TIMEOUT';
  constructor(operation: string) {
    super(`Gateway timed out while trying to ${operation}`);
    this.name = 'GatewayTimeoutError';
  }
}

export class GatewayDeclinedError extends Error {
  readonly code = 'REFUND_DECLINED';
  constructor() {
    super('Gateway declined the refund request');
    this.name = 'GatewayDeclinedError';
  }
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function getChaos(): Promise<ChaosMode> {
  const row = await orm.Setting.whereUnique({ key: CHAOS_KEY }).first();
  const value = row?.value;
  return CHAOS_MODES.find((m) => m === value) ?? 'off';
}

export async function setChaos(mode: ChaosMode) {
  await orm.Setting.upsert({
    create: { key: CHAOS_KEY, value: mode },
    update: { value: mode },
    conflictOn: { key: CHAOS_KEY },
  });
}

async function simulate(
  operation: 'fetch transaction logs' | 'process the refund',
) {
  await sleep(LATENCY_MS);
  const mode = await getChaos();

  if (mode === 'timeout_once') {
    await setChaos('off');
    await sleep(TIMEOUT_MS);
    throw new GatewayTimeoutError(operation);
  }
  if (mode === 'timeout_always') {
    await sleep(TIMEOUT_MS);
    throw new GatewayTimeoutError(operation);
  }
  if (mode === 'decline_refund' && operation === 'process the refund') {
    throw new GatewayDeclinedError();
  }
}

export const gateway = {
  async fetchLogs(paymentId: string) {
    await simulate('fetch transaction logs');
    return orm.GatewayLog.where({ paymentId })
      .orderBy((l) => l.createdAt.asc())
      .all();
  },

  async refund(paymentId: string, amountPaise: number) {
    await simulate('process the refund');
    return {
      refundId: `RFND-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      paymentId,
      amountPaise,
    };
  },
};
