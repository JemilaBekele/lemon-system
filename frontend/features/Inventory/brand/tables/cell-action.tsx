'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { IconDotsVertical, IconEdit, IconTrash } from '@tabler/icons-react';
import { AlertModal } from '@/components/modal/alert-modal';
import { PermissionGuard } from '@/components/PermissionGuard';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Modal } from '@/components/ui/modal';
import { IBrand } from '@/models/Brand';
import { deleteBrand } from '@/service/Brand';
import { PERMISSIONS } from '@/stores/permissions';
import BrandForm from '../form';

export const BrandCellAction = ({ data }: { data: IBrand }) => {
  const [loading, setLoading] = useState(false);
  const [openDelete, setOpenDelete] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const router = useRouter();

  const onConfirmDelete = async () => {
    setLoading(true);
    try {
      await deleteBrand(data.id);
      toast.success('Brand deleted');
      router.refresh();
    } catch (err) {
      // e.g. "Brand still has 3 product(s)..."
      const message = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      toast.error(message || 'Error deleting brand. Please try again.');
    } finally {
      setLoading(false);
      setOpenDelete(false);
    }
  };

  return (
    <>
      <AlertModal
        isOpen={openDelete}
        onClose={() => setOpenDelete(false)}
        onConfirm={onConfirmDelete}
        loading={loading}
      />
      <Modal
        title='Edit Brand'
        description='The next product sync copies the change to the online shop.'
        isOpen={openEdit}
        onClose={() => setOpenEdit(false)}
        size='sm'
      >
        {openEdit && (
          <BrandForm
            initialData={data}
            onSaved={() => {
              setOpenEdit(false);
              router.refresh();
            }}
            onCancel={() => setOpenEdit(false)}
          />
        )}
      </Modal>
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
            requiredPermission={PERMISSIONS.BRAND.UPDATE.name}
            fallback='hide'
          >
            <DropdownMenuItem onClick={() => setOpenEdit(true)}>
              <IconEdit className='mr-2 h-4 w-4' /> Update
            </DropdownMenuItem>
          </PermissionGuard>
          <PermissionGuard
            requiredPermission={PERMISSIONS.BRAND.DELETE.name}
            fallback='hide'
          >
            <DropdownMenuItem onClick={() => setOpenDelete(true)}>
              <IconTrash className='mr-2 h-4 w-4' /> Delete
            </DropdownMenuItem>
          </PermissionGuard>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
