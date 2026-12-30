import PageContainer from '@/components/layout/page-container';
import { PermissionGuard } from '@/components/PermissionGuard';
import CustomerHistory from '@/features/customer/history';
import { PERMISSIONS } from '@/stores/permissions';

export const metadata = {
  title: 'Dashboard : Customer History'
};

type PageProps = { params: Promise<{ id: string }> };

export default async function Page(props: PageProps) {
  const { id } = await props.params;
  return (
    <PageContainer scrollable>
      <PermissionGuard requiredPermission={PERMISSIONS.CUSTOMER.VIEW_ALL.name}>
        <CustomerHistory key={id} customerId={id} />
      </PermissionGuard>
    </PageContainer>
  );
}
