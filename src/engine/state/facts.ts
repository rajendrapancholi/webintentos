import { lastMonthRange, rangeToParams } from '@/lib/dates';
import { parseIds } from '@/lib/params';
import type { Facts } from '@/engine/types';

export const idsKey = (ids: string[]) => [...new Set(ids)].sort().join(',');

export const V = {
  dashboard: 'dashboard',
  products: 'products',
  compare: (ids: string[]) => `compare:${idsKey(ids)}`,
  orders: (f: { from?: string; to?: string; status?: string }) =>
    `orders:${f.from ?? ''}|${f.to ?? ''}|${f.status ?? ''}`,
  payments: (status?: string) => `payments:${status ?? ''}`,
  payment: (ref: string) => `payment:${ref}`,
  reports: (r: { from: string; to: string }) => `reports:${r.from}|${r.to}`,
};

export const PAGE_RESET: Facts = {
  selection: '',
  'logs.loaded': '',
  'failure.explained': '',
};
export const holds = (facts: Facts, cond: Facts) =>
  Object.entries(cond).every(([k, v]) => (facts[k] ?? '') === v);

export const normalize = (facts: Facts): Facts =>
  Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== ''));

export function factsFromUrl(url: string, now: Date = new Date()): Facts {
  const u = new URL(url, 'http://app.local');
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const sp = u.searchParams;
  const get = (k: string) => sp.get(k) ?? undefined;

  if (path === '/' || path === '/dashboard') return { view: V.dashboard };
  if (path === '/products') {
    return normalize({
      view: V.products,
      selection: idsKey(parseIds(sp.getAll('selected'))),
    });
  }
  if (path === '/products/compare')
    return { view: V.compare(parseIds(sp.getAll('ids'))) };
  if (path === '/orders') {
    return {
      view: V.orders({
        from: get('from'),
        to: get('to'),
        status: get('status'),
      }),
    };
  }
  if (path === '/payments') return { view: V.payments(get('status')) };
  if (path.startsWith('/payments/')) {
    return {
      view: V.payment(decodeURIComponent(path.slice('/payments/'.length))),
    };
  }
  if (path === '/reports') {
    const d = rangeToParams(lastMonthRange(now)); // page's default
    return {
      view: V.reports({ from: get('from') ?? d.from, to: get('to') ?? d.to }),
    };
  }
  return { view: path.slice(1) };
}
