import PageContainer from '@/components/layout/page-container';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { DataTableSkeleton } from '@/components/ui/table/data-table-skeleton';
import { searchParamsCache } from '@/lib/searchparams';

import { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';
import StoreSellListingPage from '@/features/Store/listing';
import UserTableAction from '@/features/Employee/components/employee-table-action';

export const metadata = {
  title: 'Dashboard: Store E-commerce Orders'
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function StoreEcommerceOrderPage({ searchParams }: PageProps) {
  const parsedParams = await searchParams;
  searchParamsCache.parse(parsedParams);

  return (
    <PageContainer scrollable={true}>
      <div className='flex flex-1 flex-col space-y-4'>
        <div className='flex items-start justify-between'>
          <Heading
            title='E-commerce Orders'
            description='Website and mobile app orders to pack and deliver from your shops.'
          />
        </div>
        <Separator />
        <Suspense
          fallback={
            <DataTableSkeleton columnCount={6} rowCount={8} filterCount={2} />
          }
        >
          {' '}
          <UserTableAction />
          <StoreSellListingPage source='ECOMMERCE' />
        </Suspense>
      </div>
    </PageContainer>
  );
}
