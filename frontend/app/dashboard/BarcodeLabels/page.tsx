import PageContainer from '@/components/layout/page-container';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { PermissionGuard } from '@/components/PermissionGuard';
import { PERMISSIONS } from '@/stores/permissions';
import BarcodeLabelsPage from '@/features/Inventory/BarcodeLabels/barcode-labels';

export const metadata = {
  title: 'Dashboard: Barcode Labels'
};

type PageProps = {
  searchParams: Promise<{ purchase?: string }>;
};

export default async function Page({ searchParams }: PageProps) {
  const { purchase } = await searchParams;
  return (
    <PageContainer scrollable>
      <div className='flex flex-1 flex-col space-y-4'>
        <Heading
          title='Barcode Labels'
          description='Print a label for every batch. Store keepers scan them when packing, so the right item and batch go out.'
        />
        <Separator />
        <PermissionGuard requiredPermission={PERMISSIONS.PRODUCT.VIEW_ALL.name}>
          <BarcodeLabelsPage key={purchase ?? 'all'} purchaseId={purchase} />
        </PermissionGuard>
      </div>
    </PageContainer>
  );
}
