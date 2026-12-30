/* eslint-disable @next/next/no-img-element */
'use client';

import { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@/components/ui/badge';
import { DataTableColumnHeader } from '@/components/ui/table/data-table-column-header';
import { normalizeImagePath } from '@/features/Inventory/catagory/form';
import { IBrand } from '@/models/Brand';
import { BrandCellAction } from './cell-action';

export const brandColumns: ColumnDef<IBrand>[] = [
  {
    accessorKey: 'logo',
    header: 'Logo',
    cell: ({ row }) => {
      const logo = normalizeImagePath(row.original.logo || undefined);
      return logo ? (
        <img
          src={logo}
          alt={`${row.original.name} logo`}
          className='h-12 w-12 rounded-md border object-contain'
        />
      ) : (
        <div className='bg-muted text-muted-foreground flex h-12 w-12 items-center justify-center rounded-md border text-center text-xs'>
          No logo
        </div>
      );
    },
    enableSorting: false
  },
  {
    accessorKey: 'name',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Brand Name' />
    ),
    cell: ({ row }) => <div className='font-medium'>{row.original.name}</div>
  },
  {
    id: 'products',
    accessorFn: (brand) => brand._count?.products ?? 0,
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Products' />
    )
  },
  {
    accessorKey: 'isActive',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Status' />
    ),
    cell: ({ row }) => (
      <Badge variant={row.original.isActive ? 'default' : 'secondary'}>
        {row.original.isActive ? 'Active' : 'Inactive'}
      </Badge>
    )
  },
  {
    accessorKey: 'createdAt',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Created At' />
    ),
    cell: ({ row }) => new Date(row.original.createdAt).toLocaleDateString()
  },
  {
    id: 'actions',
    cell: ({ row }) => <BrandCellAction data={row.original} />
  }
];
