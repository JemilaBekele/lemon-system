/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ICategory, ISubCategory } from '@/models/Category';
import { createCategory, createSubCategory } from '@/service/Category';

// Same limits as the category pages
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
];

interface QuickCategoryFormProps {
  /** Set to add a subcategory under this category; leave out to add a category */
  parentCategory?: { id: string; name: string };
  onCreated: (created: ICategory | ISubCategory) => void;
  onCancel: () => void;
}

// Adds a category or subcategory without leaving the product form
export default function QuickCategoryForm({
  parentCategory,
  onCreated,
  onCancel
}: QuickCategoryFormProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [imageError, setImageError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [isSaving, setIsSaving] = useState(false);
  const label = parentCategory ? 'Subcategory' : 'Category';

  // Free the preview when it is replaced or the window closes
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const clearImage = () => {
    setImage(null);
    setPreview('');
    if (fileInput.current) fileInput.current.value = '';
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setImageError('Only jpg, png, webp allowed');
      clearImage();
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setImageError('Max size is 5MB');
      clearImage();
      return;
    }
    setImageError('');
    setImage(file);
    setPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const trimmed = name.trim();
    if (!trimmed) {
      setError(`${label} name is required`);
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('name', trimmed);
      if (parentCategory) formData.append('categoryId', parentCategory.id);
      if (image) formData.append('image', image);

      const created = parentCategory
        ? (await createSubCategory(formData)).subCategory
        : (await createCategory(formData)).category;
      toast.success(`${label} created`);
      onCreated(created);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          `Failed to create ${label.toLowerCase()}`
      );
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className='space-y-4'>
      <div className='space-y-2'>
        <Label htmlFor='quick-category-name'>{label} name</Label>
        <Input
          id='quick-category-name'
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
        <Label htmlFor='quick-category-image'>{label} image (optional)</Label>
        {preview && (
          <div className='flex items-end gap-2'>
            <img
              src={preview}
              alt={`${label} preview`}
              className='h-28 w-28 rounded border object-cover'
            />
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={clearImage}
              disabled={isSaving}
            >
              Remove
            </Button>
          </div>
        )}
        <Input
          ref={fileInput}
          id='quick-category-image'
          type='file'
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          onChange={handleImageChange}
          disabled={isSaving}
          aria-invalid={!!imageError}
        />
        {imageError && (
          <p role='alert' className='text-destructive text-sm'>
            {imageError}
          </p>
        )}
      </div>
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
          {isSaving ? 'Saving...' : `Create ${label}`}
        </Button>
      </div>
    </form>
  );
}
