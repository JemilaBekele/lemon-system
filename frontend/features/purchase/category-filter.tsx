'use client';

import { parseAsInteger, parseAsString, useQueryStates } from 'nuqs';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { PURCHASE_CATEGORY_OPTIONS } from '@/models/purchase';

export default function PurchaseCategoryFilter() {
  const [{ purchaseCategory }, setFilters] = useQueryStates({
    purchaseCategory: parseAsString.withDefault('all'),
    page: parseAsInteger.withDefault(1)
  });

  return (
    <div className='mb-4 flex flex-col gap-2'>
      <Label htmlFor='purchaseCategory'>Category</Label>
      <Select
        value={purchaseCategory}
        // Back to page 1: the filtered list can be shorter
        onValueChange={(value) =>
          setFilters({
            purchaseCategory: value === 'all' ? null : value,
            page: 1
          })
        }
      >
        <SelectTrigger id='purchaseCategory' className='w-full md:w-40'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='all'>All</SelectItem>
          {PURCHASE_CATEGORY_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
          <SelectItem value='none'>Not set</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
