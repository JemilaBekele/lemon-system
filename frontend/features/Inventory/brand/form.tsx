/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { normalizeImagePath } from '@/features/Inventory/catagory/form';
import { IBrand } from '@/models/Brand';
import { createBrand, updateBrand } from '@/service/Brand';

// Same limits as the category pages
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
];

interface BrandFormProps {
  /** The brand to edit; leave out to add one */
  initialData?: IBrand | null;
  onSaved: (brand: IBrand) => void;
  onCancel: () => void;
}

export default function BrandForm({
  initialData,
  onSaved,
  onCancel
}: BrandFormProps) {
  const [name, setName] = useState(initialData?.name || '');
  const [isActive, setIsActive] = useState(initialData?.isActive ?? true);
  const [logo, setLogo] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [logoError, setLogoError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Free the preview when it is replaced or the window closes
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    const problem = !file
      ? ''
      : !ACCEPTED_IMAGE_TYPES.includes(file.type)
        ? 'Only jpg, png, webp allowed'
        : file.size > MAX_FILE_SIZE
          ? 'Max size is 5MB'
          : '';
    if (problem) e.target.value = '';
    const accepted = problem ? null : file;
    setLogoError(problem);
    setLogo(accepted);
    setPreview(accepted ? URL.createObjectURL(accepted) : '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Brand name is required');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('name', trimmed);
      formData.append('isActive', String(isActive));
      if (logo) formData.append('logo', logo);
      const brand = initialData
        ? await updateBrand(initialData.id, formData)
        : await createBrand(formData);
      toast.success(initialData ? 'Brand updated' : 'Brand created');
      onSaved(brand);
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      setError(message || 'Failed to save the brand');
      setIsSaving(false);
    }
  };

  const shownLogo =
    preview || normalizeImagePath(initialData?.logo || undefined);

  return (
    <form onSubmit={handleSubmit} className='space-y-4'>
      <div className='space-y-2'>
        <Label htmlFor='brand-name'>Brand name</Label>
        <Input
          id='brand-name'
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          aria-invalid={!!error}
        />
        {error && (
          <p role='alert' className='text-destructive text-sm'>
            {error}
          </p>
        )}
      </div>
      <div className='space-y-2'>
        <Label htmlFor='brand-logo'>Brand logo (optional)</Label>
        {shownLogo && (
          <img
            src={shownLogo}
            alt='Brand logo'
            className='h-28 w-28 rounded border object-contain'
          />
        )}
        <Input
          id='brand-logo'
          type='file'
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          onChange={handleLogoChange}
          disabled={isSaving}
        />
        {logoError && (
          <p role='alert' className='text-destructive text-sm'>
            {logoError}
          </p>
        )}
      </div>
      <label className='flex cursor-pointer items-center gap-2 text-sm'>
        <Checkbox
          checked={isActive}
          onCheckedChange={(checked) => setIsActive(checked === true)}
        />
        Active
      </label>
      <div className='flex justify-end gap-2'>
        <Button
          type='button'
          variant='outline'
          onClick={onCancel}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button type='submit' disabled={isSaving}>
          {isSaving ? 'Saving...' : initialData ? 'Update Brand' : 'Save Brand'}
        </Button>
      </div>
    </form>
  );
}
