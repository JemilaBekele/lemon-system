import PageContainer from '@/components/layout/page-container';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { DataTableSkeleton } from '@/components/ui/table/data-table-skeleton';
import BrandListingPage from '@/features/Inventory/brand/listing';
import { searchParamsCache } from '@/lib/searchparams';
import { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';
import AddBrandButton from '@/features/Inventory/brand/add-button';
import { PermissionGuard } from '@/components/PermissionGuard';
import { PERMISSIONS } from '@/stores/permissions';
import ItemTableAction from '@/features/genralinfo/Branch/tableaction';

export const metadata = {
  title: 'Dashboard: Brand'
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function BrandPage({ searchParams }: PageProps) {
  const parsedParams = await searchParams;
  searchParamsCache.parse(parsedParams);

  return (
    <PageContainer scrollable={false}>
      <div className='flex flex-1 flex-col space-y-4'>
        <div className='flex items-start justify-between'>
          <Heading
            title='Brands'
            description='Brands of your products. The product sync copies them to the online shop.'
          />

          <PermissionGuard
            requiredPermission={PERMISSIONS.BRAND.CREATE.name}
            fallback='hide'
          >
            <AddBrandButton />
          </PermissionGuard>
        </div>
        <Separator />
        <Suspense
          fallback={
            <DataTableSkeleton columnCount={6} rowCount={8} filterCount={2} />
          }
        >
          <ItemTableAction />
          <BrandListingPage />
        </Suspense>
      </div>
    </PageContainer>
  );
}
