import { describe, expect, it } from 'vitest';

import { parseWithRules } from '@/engine/intent/rule-parser';
import golden from './golden-intents.json';

const NOW = new Date('2026-11-15T10:00:00Z');

describe('rule parser: golden intents', () => {
  for (const g of golden as {
    text: string;
    kind: string | null;
    mentions?: Record<string, unknown>;
  }[]) {
    it(`"${g.text}" -> ${g.kind ?? 'unsupported'}`, () => {
      const p = parseWithRules(g.text, NOW);
      expect(p.kind).toBe(g.kind);
      if (g.mentions) expect(p.mentions).toMatchObject(g.mentions);
      expect(p.source).toBe('rules');
    });
  }
});

describe('rule parser: details', () => {
  it("resolves 'last month' with the assumption attached", () => {
    const p = parseWithRules("Prepare a report using last month's data", NOW);
    expect(p.mentions.range).toMatchObject({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(p.mentions.range?.label).toContain('last month');
  });

  it("keeps 'cancelled' (a status) apart from 'cancel' (an action)", () => {
    expect(parseWithRules('show cancelled orders', NOW).kind).toBe(
      'show_orders',
    );
    expect(parseWithRules('cancel order ORD-2044', NOW).kind).toBe(
      'cancel_order',
    );
  });

  it('flags a vague period instead of guessing', () => {
    expect(
      parseWithRules('prepare a sales report for recently', NOW).mentions
        .vagueRange,
    ).toBe('recently');
  });

  it('is confident about clear requests and unsure about thin ones', () => {
    expect(
      parseWithRules('Refund PAY-1044', NOW).confidence,
    ).toBeGreaterThanOrEqual(0.9);
    expect(parseWithRules('orders', NOW).confidence).toBeLessThan(0.7);
  });
});
