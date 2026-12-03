import type { Metadata } from 'next';

import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Label, Select } from '@/components/ui/form-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatInr } from '@/lib/format';
import { first, parseIds, type SearchParams } from '@/lib/params';
import { listCategories, listProducts } from '@/services/products.service';

export const metadata: Metadata = { title: 'Products' };
export const dynamic = 'force-dynamic';

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const query = first(sp.query);
  const category = first(sp.category);
  const selected = new Set(parseIds(sp.selected));

  const [products, categories] = await Promise.all([
    listProducts({ query, category }),
    listCategories(),
  ]);

  return (
    <div>
      <PageHeader
        title="Products"
        description="Select two to four products to compare them side by side."
      />

      <form className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="query">Search</Label>
          <Input
            id="query"
            name="query"
            defaultValue={query}
            placeholder="Product name"
            className="w-56"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="category">Category</Label>
          <Select
            id="category"
            name="category"
            defaultValue={category ?? ''}
            className="w-44"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      <form action="/products/compare">
        <Card className="overflow-hidden">
          {products.length === 0 ? (
            <EmptyState
              title="No products match"
              description="Try a different name or clear the category filter."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    <span className="sr-only">Select</span>
                  </TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Rating</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        name="ids"
                        value={p.id}
                        defaultChecked={selected.has(p.id)}
                        aria-label={`Select ${p.name}`}
                        className="size-4 accent-primary"
                      />
                    </TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.category}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {formatInr(p.pricePaise)}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {p.rating.toFixed(1)}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {p.stock <= 5 ? (
                        <Badge variant="warning">Low: {p.stock}</Badge>
                      ) : (
                        p.stock
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        {products.length > 0 ? (
          <div className="mt-3 flex justify-end">
            <Button type="submit">Compare selected</Button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
