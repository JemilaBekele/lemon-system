'use client';

import { AlertModal } from '@/components/modal/alert-modal';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { ICustomer } from '@/models/customer';
import { deleteCustomer } from '@/service/customer';
import { PermissionGuard } from '@/components/PermissionGuard';
import { PERMISSIONS } from '@/stores/permissions';

import {
  IconEdit,
  IconDotsVertical,
  IconHistory,
  IconTrash
} from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

interface CustomerCellActionProps {
  data: ICustomer;
}

export const CustomerCellAction: React.FC<CustomerCellActionProps> = ({
  data
}) => {
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const onConfirm = async () => {
    if (!data?.id) {
      toast.error('Customer ID is missing. Cannot delete customer.');
      return;
    }

    setLoading(true);
    try {
      await deleteCustomer(data.id);
      setOpen(false);
      router.refresh();
      toast.success('Customer deleted successfully');
    } catch  {
      toast.error('Error deleting customer. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onConfirm}
        loading={loading}
      />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant='ghost' className='h-8 w-8 p-0'>
            <span className='sr-only'>Open menu</span>
            <IconDotsVertical className='h-4 w-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuLabel>Actions</DropdownMenuLabel>

          <PermissionGuard
            requiredPermission={PERMISSIONS.CUSTOMER.VIEW_ALL.name}
            fallback='hide'
          >
            <DropdownMenuItem
              onClick={() =>
                router.push(`/dashboard/customer/${data.id}/history`)
              }
            >
              <IconHistory className='mr-2 h-4 w-4' /> History
            </DropdownMenuItem>
          </PermissionGuard>

          <PermissionGuard
            requiredPermission={PERMISSIONS.CUSTOMER.UPDATE.name}
          >
            <DropdownMenuItem
              onClick={() => router.push(`/dashboard/customer/${data.id}`)}
            >
              <IconEdit className='mr-2 h-4 w-4' /> Update
            </DropdownMenuItem>
          </PermissionGuard>

          <PermissionGuard
            requiredPermission={PERMISSIONS.CUSTOMER.DELETE.name}
          >
            <DropdownMenuItem onClick={() => setOpen(true)}>
              <IconTrash className='mr-2 h-4 w-4' /> Delete
            </DropdownMenuItem>
          </PermissionGuard>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
