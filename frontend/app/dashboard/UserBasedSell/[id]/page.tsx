import FormCardSkeleton from '@/components/form-card-skeleton';
import PageContainer from '@/components/layout/page-container';
import EditOrder from '@/features/Shop/edit-order';
import { Suspense } from 'react';

export const metadata = {
  title: 'Dashboard : Sales'
};

type PageProps = { params: Promise<{ id: string }> };

export default async function Page(props: PageProps) {
  const params = await props.params;
  return (
    <PageContainer scrollable>
      <div className='flex-1 space-y-4'>
        <Suspense fallback={<FormCardSkeleton />}>
          <EditOrder
            key={params.id}
            sellId={params.id}
            returnUrl='/dashboard/UserBasedSell'
          />
        </Suspense>
      </div>
    </PageContainer>
  );
}
