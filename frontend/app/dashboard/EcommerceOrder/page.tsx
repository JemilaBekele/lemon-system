import PageContainer from '@/components/layout/page-container';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { DataTableSkeleton } from '@/components/ui/table/data-table-skeleton';
import { searchParamsCache } from '@/lib/searchparams';

import { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';
import SellListingPage from '@/features/Shop/table/listing';
import UserTableAction from '@/features/Employee/components/employee-table-action';

export const metadata = {
  title: 'Dashboard: E-commerce Orders'
};

type PageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function EcommerceOrderPage({ searchParams }: PageProps) {
  const parsedParams = await searchParams;
  searchParamsCache.parse(parsedParams);

  return (
    <PageContainer scrollable={true}>
      <div className='flex flex-1 flex-col space-y-4'>
        <div className='flex items-start justify-between'>
          <Heading title='E-commerce Orders' description='Orders placed on the website and mobile app.' />
        </div>
        <Separator />
        <Suspense
          fallback={
            <DataTableSkeleton columnCount={6} rowCount={8} filterCount={2} />
          }
        >
          {' '}
          <UserTableAction />
          <SellListingPage source='ECOMMERCE' />
        </Suspense>
      </div>
    </PageContainer>
  );
}
