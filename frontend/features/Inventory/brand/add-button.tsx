'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import BrandForm from './form';

export default function AddBrandButton() {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  return (
    <>
      <Button onClick={() => setOpen(true)} className='text-xs md:text-sm'>
        <Plus className='mr-2 h-4 w-4' />
        Add New Brand
      </Button>
      <Modal
        title='Add New Brand'
        description='The next product sync copies it to the online shop.'
        isOpen={open}
        onClose={() => setOpen(false)}
        size='sm'
      >
        {open && (
          <BrandForm
            onSaved={() => {
              setOpen(false);
              router.refresh();
            }}
            onCancel={() => setOpen(false)}
          />
        )}
      </Modal>
    </>
  );
}
