const qs = (path: string, params: Record<string, string | undefined>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `${path}?${s}` : path;
};

export const urls = {
  products: (selected?: string[]) =>
    qs('/products', { selected: selected?.join(',') }),
  compare: (ids: string[]) => qs('/products/compare', { ids: ids.join(',') }),
  orders: (f: { from?: string; to?: string; status?: string }) =>
    qs('/orders', f),
  payments: (status?: string) => qs('/payments', { status }),
  payment: (ref: string) => `/payments/${encodeURIComponent(ref)}`,
  reports: (r: { from: string; to: string }) => qs('/reports', r),
  reportExport: (id: string) => `/api/reports/${encodeURIComponent(id)}/export`,
};
