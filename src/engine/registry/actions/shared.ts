import { z } from 'zod';

export const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');
export const nonEmpty = z.string().min(1);
export const rangeKey = (r: { from: string; to: string }) =>
  `${r.from}|${r.to}`;
