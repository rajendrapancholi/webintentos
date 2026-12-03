import { describe, expect, it } from 'vitest';

import { parseDatePhrase } from '@/engine/intent/date-phrases';

const NOW = new Date('2026-11-15T10:00:00Z'); // Sunday, 15 Nov 2026 (IST)
const range = (s: string, now = NOW) => {
  const r = parseDatePhrase(s, now);
  return r.type === 'range' ? r.range : r;
};

describe('date phrases', () => {
  it('calendar months', () => {
    expect(range('last month')).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(range('this month')).toEqual({
      from: '2026-11-01',
      to: '2026-11-15',
    });
  });

  it('rolls the year over correctly', () => {
    expect(range('last month', new Date('2027-01-10T10:00:00Z'))).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it("uses IST: just after midnight IST on 1 Dec, 'last month' is November", () => {
    expect(range('last month', new Date('2026-11-30T20:00:00Z'))).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('relative days and weeks', () => {
    expect(range('last 30 days')).toEqual({
      from: '2026-10-17',
      to: '2026-11-15',
    });
    expect(range('last week')).toEqual({
      from: '2026-11-02',
      to: '2026-11-08',
    });
    expect(range('this week')).toEqual({
      from: '2026-11-09',
      to: '2026-11-15',
    });
    expect(range('yesterday')).toEqual({
      from: '2026-11-14',
      to: '2026-11-14',
    });
  });

  it('month names, with and without a year', () => {
    expect(range('sales for October')).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(range('oct 2025')).toEqual({ from: '2025-10-01', to: '2025-10-31' });
    expect(range('December')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(range('November')).toEqual({ from: '2026-11-01', to: '2026-11-15' });
  });

  it("does not treat the verb 'may' as a month", () => {
    expect(parseDatePhrase('may I see the report', NOW).type).toBe('none');
    expect(range('sales in May')).toEqual({
      from: '2026-05-01',
      to: '2026-05-31',
    });
  });

  it('explicit ISO dates, even reversed', () => {
    expect(range('from 2026-10-05 to 2026-10-20')).toEqual({
      from: '2026-10-05',
      to: '2026-10-20',
    });
    expect(range('2026-10-20 to 2026-10-05')).toEqual({
      from: '2026-10-05',
      to: '2026-10-20',
    });
    expect(range('on 2026-10-05')).toEqual({
      from: '2026-10-05',
      to: '2026-10-05',
    });
  });

  it('labels the assumption it made, but not for explicit dates', () => {
    const rel = parseDatePhrase('last month', NOW);
    expect(rel.type === 'range' && rel.label).toBe(
      '"last month" means 1 Oct 2026 to 31 Oct 2026',
    );
    const abs = parseDatePhrase('2026-10-05 to 2026-10-20', NOW);
    expect(abs.type === 'range' && abs.label).toBeUndefined();
  });

  it('flags vague phrases instead of guessing', () => {
    expect(parseDatePhrase('sales recently', NOW)).toEqual({
      type: 'vague',
      phrase: 'recently',
    });
    expect(parseDatePhrase('hello', NOW)).toEqual({ type: 'none' });
  });
});
