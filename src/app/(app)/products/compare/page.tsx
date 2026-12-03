import type { Metadata } from 'next';
import Link from 'next/link';

import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { parseIds, type SearchParams } from '@/lib/params';
import { compareProducts } from '@/services/products.service';

export const metadata: Metadata = { title: 'Compare products' };
export const dynamic = 'force-dynamic';

// State URL: ?ids=a&ids=b&ids=c
export default async function ComparePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const ids = parseIds(sp.ids).slice(0, 4);
  const comparison = await compareProducts(ids);
  const back = (
    <Link href="/products">
      <Button variant="outline" size="sm">
        Back to products
      </Button>
    </Link>
  );

  if (comparison.products.length < 2) {
    return (
      <div>
        <PageHeader title="Compare products" actions={back} />
        <Card>
          <EmptyState
            title="Pick at least two products"
            description="Select products on the Products page, then choose Compare selected."
          />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Compare products"
        description="Rows where the products differ are highlighted; identical rows are dimmed."
        actions={back}
      />
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-40">
                <span className="sr-only">Attribute</span>
              </TableHead>
              {comparison.products.map((p) => (
                <TableHead
                  key={p.id}
                  className="text-sm font-semibold text-foreground"
                >
                  {p.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {comparison.rows.map((row) => {
              const differs = new Set(row.values).size > 1;
              return (
                <TableRow
                  key={row.label}
                  className={cn(differs && 'bg-accent/40')}
                >
                  <TableCell className="font-medium">{row.label}</TableCell>
                  {row.values.map((v, i) => (
                    <TableCell
                      key={i}
                      className={cn(
                        'tabular',
                        !differs && 'text-muted-foreground',
                      )}
                    >
                      {v}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
