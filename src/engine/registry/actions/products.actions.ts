import { z } from 'zod';

import { defineAction } from '@/engine/registry/registry';
import { idsKey, V } from '@/engine/state/facts';
import { urls } from '@/engine/state/urls';
import { compareProducts, getProductsByIds } from '@/services/products.service';
import { nonEmpty } from './shared';

export const productsSelect = defineAction({
  name: 'products.select',
  description: 'Select products on the Products page (two to four).',
  params: z.object({ ids: z.array(nonEmpty).min(1).max(4) }),
  requires: ['products:read'],
  risk: 'low',
  mutates: false,
  label: (p) => `Select ${p.ids.length} products`,
  bind: (e) => (e.productIds?.length ? { ids: e.productIds } : null),
  pre: () => ({ view: V.products }),
  eff: (p) => ({ selection: idsKey(p.ids) }),
  run: async (_ctx, p) => ({
    ui: { type: 'navigate', url: urls.products(p.ids) },
  }),
  verify: async (_ctx, p) => {
    const found = await getProductsByIds(p.ids);
    const wanted = new Set(p.ids).size;
    return found.length === wanted
      ? {
          ok: true,
          message: `${found.length} products selected`,
          observed: found.map((f) => f.name),
        }
      : {
          ok: false,
          message: `Only ${found.length} of ${wanted} products exist`,
        };
  },
});

export const productsCompare = defineAction({
  name: 'products.compare',
  description: 'Open the side-by-side comparison of the selected products.',
  params: z.object({ ids: z.array(nonEmpty).min(2).max(4) }),
  requires: ['products:read'],
  risk: 'low',
  mutates: false,
  label: (p) => `Compare ${p.ids.length} products`,
  bind: (e) =>
    e.productIds && e.productIds.length >= 2 ? { ids: e.productIds } : null,
  pre: (p) => ({ view: V.products, selection: idsKey(p.ids) }),
  eff: (p) => ({ view: V.compare(p.ids), selection: '' }),
  run: async (_ctx, p) => ({
    ui: { type: 'navigate', url: urls.compare(p.ids) },
    data: await compareProducts(p.ids),
  }),
  verify: async (_ctx, p) => {
    const cmp = await compareProducts(p.ids);
    const wanted = new Set(p.ids).size;
    return cmp.products.length === wanted && cmp.rows.length > 0
      ? {
          ok: true,
          message: `Comparing ${cmp.products.map((x) => x.name).join(', ')}`,
          observed: cmp.rows.length,
        }
      : {
          ok: false,
          message: `Could only load ${cmp.products.length} of ${wanted} products`,
        };
  },
});

export const productsActions = [productsSelect, productsCompare];
