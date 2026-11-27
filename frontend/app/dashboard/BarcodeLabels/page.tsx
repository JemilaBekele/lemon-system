import PageContainer from '@/components/layout/page-container';
import { Heading } from '@/components/ui/heading';
import { Separator } from '@/components/ui/separator';
import { PermissionGuard } from '@/components/PermissionGuard';
import { PERMISSIONS } from '@/stores/permissions';
import BarcodeLabelsPage from '@/features/Inventory/BarcodeLabels/barcode-labels';

export const metadata = {
  title: 'Dashboard: Barcode Labels'
};

export default function Page() {
  return (
    <PageContainer scrollable>
      <div className='flex flex-1 flex-col space-y-4'>
        <Heading
          title='Barcode Labels'
          description='Print barcode labels for products and variants. Store keepers scan them when packing online orders.'
        />
        <Separator />
        <PermissionGuard requiredPermission={PERMISSIONS.PRODUCT.VIEW_ALL.name}>
          <BarcodeLabelsPage />
        </PermissionGuard>
      </div>
    </PageContainer>
  );
}
