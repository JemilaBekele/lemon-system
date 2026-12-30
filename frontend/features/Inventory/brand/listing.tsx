'use client';

import { useEffect, useState } from 'react';
import { parseAsInteger, parseAsString, useQueryStates } from 'nuqs';
import { useDataVersion } from '@/lib/data-version';
import { getBrands } from '@/service/Brand';
import { brandColumns } from './tables/columns';
import { DataTable } from '@/components/ui/table/data-table';
import { DataTableSkeleton } from '@/components/ui/table/data-table-skeleton';
import { IBrand } from '@/models/Brand';

export default function BrandListingPage() {
  const [{ page, limit, q }] = useQueryStates({
    page: parseAsInteger.withDefault(1),
    limit: parseAsInteger.withDefault(10),
    q: parseAsString.withDefault('')
  });
  const dataVersion = useDataVersion();
  const [brands, setBrands] = useState<IBrand[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getBrands()
      .then((list) => {
        if (cancelled) return;
        setBrands(list);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  if (failed)
    return (
      <div className='p-4 text-red-500'>
        Error loading brands. Please try again later.
      </div>
    );
  if (!brands)
    return <DataTableSkeleton columnCount={6} rowCount={8} filterCount={2} />;

  const search = q.trim().toLowerCase();
  const filtered = brands.filter((brand) =>
    brand.name.toLowerCase().includes(search)
  );
  const start = (page - 1) * limit;

  return (
    <DataTable
      data={filtered.slice(start, start + limit)}
      totalItems={filtered.length}
      columns={brandColumns}
    />
  );
}
