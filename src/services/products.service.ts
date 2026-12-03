import type { Scalars } from '@prisma/orm-postgres/family-contract/types';
import type { Models } from '../../prisma/contract.d';
import { formatInr } from '@/lib/format';
import { db } from '@/lib/db';

const orm = db.orm.public;

type Product = Scalars<Models.public_Product>;
type Specs = Record<string, string>;

const asSpecs = (value: unknown): Specs =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Specs)
    : {};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

export async function listProducts(
  filter: { query?: string; category?: string } = {},
) {
  const { query, category } = filter;

  const base = orm.Product;
  const byCategory = category
    ? base.where((p) => p.category.ilike(escapeLike(category)))
    : base;
  const byQuery = query
    ? byCategory.where((p) => p.name.ilike(`%${escapeLike(query)}%`))
    : byCategory;

  return byQuery.orderBy([(p) => p.category.asc(), (p) => p.name.asc()]).all();
}

export async function listCategories() {
  const rows = await orm.Product.select('category')
    .distinct('category')
    .orderBy((p) => p.category.asc())
    .all();
  return rows.map((r) => r.category);
}

export async function getProductsByIds(ids: string[]) {
  return orm.Product.where((p) => p.id.in(ids)).all();
}

export async function resolveProductName(name: string) {
  const needle = name.trim();
  const matches = await orm.Product.where((p) =>
    p.name.ilike(`%${escapeLike(needle)}%`),
  )
    .orderBy((p) => p.name.asc())
    .all();
  const exact = matches.find(
    (p) => p.name.toLowerCase() === needle.toLowerCase(),
  );
  return { name: needle, matches: exact ? [exact] : matches };
}

export type ProductComparison = {
  products: { id: string; name: string }[];
  rows: { label: string; values: string[] }[];
};

export async function compareProducts(
  ids: string[],
): Promise<ProductComparison> {
  const found = await getProductsByIds(ids);
  const ordered = ids
    .map((id) => found.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  const specLabels = [
    ...new Set(ordered.flatMap((p) => Object.keys(asSpecs(p.specs)))),
  ];

  return {
    products: ordered.map((p) => ({ id: p.id, name: p.name })),
    rows: [
      { label: 'Price', values: ordered.map((p) => formatInr(p.pricePaise)) },
      {
        label: 'Rating',
        values: ordered.map((p) => `${p.rating.toFixed(1)} / 5`),
      },
      { label: 'In stock', values: ordered.map((p) => String(p.stock)) },
      ...specLabels.map((label) => ({
        label,
        values: ordered.map((p) => asSpecs(p.specs)[label] ?? '—'),
      })),
    ],
  };
}
