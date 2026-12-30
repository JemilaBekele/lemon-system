import PageContainer from '@/components/layout/page-container';
import { buttonVariants } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { DataTableSkeleton } from '@/components/ui/table/data-table-skeleton';
import UserTableAction from '@/features/Employee/components/employee-table-action';
import PurchaseCategoryFilter from '@/features/purchase/category-filter';
import PurchaseListingPage from '@/features/purchase/listing';
import ImportPurchaseExcel from '@/features/purchase/import-excel';
import { searchParamsCache } from '@/lib/searchparams';
import { cn } from '@/lib/utils';
import { IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';

import { PermissionGuard } from '@/components/PermissionGuard';
import { PERMISSIONS } from '@/stores/permissions';

export const metadata = {
  title: 'Dashboard: Purchase'
};

type pageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function PurchasePage(props: pageProps) {
  const searchParams = await props.searchParams;
  // Allow nested RSCs to access the search params (in a type-safe way)
  searchParamsCache.parse(searchParams);

  // This key is used for invoke suspense if any of the search params changed (used for filters).
  // const key = serialize({ ...searchParams });

  return (
    <PageContainer scrollable={false}>
      <div className='flex flex-1 flex-col space-y-4'>
        <div className='flex items-start justify-between'>
          <Heading title='Purchase' description='Manage Purchase ' />
          <PermissionGuard
            requiredPermission={PERMISSIONS.PURCHASE.CREATE.name}
          >
            <div className='flex items-center gap-2'>
              <ImportPurchaseExcel />
              <Link
                href='/dashboard/purchase/new'
                className={cn(buttonVariants(), 'text-xs md:text-sm')}
              >
                <IconPlus className='mr-2 h-4 w-4' /> Add New Purchase
              </Link>
            </div>
          </PermissionGuard>
        </div>
        <Separator />
        <div className='flex flex-col md:flex-row md:items-end md:gap-4'>
          <div className='flex-1'>
            <UserTableAction />
          </div>
          <PurchaseCategoryFilter />
        </div>

        <Suspense
          // key={key}
          fallback={
            <DataTableSkeleton columnCount={5} rowCount={8} filterCount={2} />
          }
        >
          <PurchaseListingPage />
        </Suspense>
      </div>
    </PageContainer>
  );
}
