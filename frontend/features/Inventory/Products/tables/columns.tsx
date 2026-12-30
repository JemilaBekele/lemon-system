/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { ColumnDef } from '@tanstack/react-table';
import { DataTableColumnHeader } from '@/components/ui/table/data-table-column-header';
import { CalendarDays, Package, Store, ShoppingCart } from 'lucide-react';
import { IProduct } from '@/models/Product';
import { ProductCellAction } from './cell-action';

type TStockLevel = 'out' | 'low' | null;

// Same rules as the main dashboard: low = at or below the product's warning
// quantity (0 = no warning set). Inactive products are not marked.
const getTotalLevel = (product: IProduct): TStockLevel => {
  if (!product.isActive) return null;
  const total = product.stockSummary.totalStock;
  if (total <= 0) return 'out';
  return total <= (product.warningQuantity ?? 0) ? 'low' : null;
};

// A shop is only marked for products it has held before
const getShopLevel = (
  product: IProduct,
  shopName: string,
  quantity: number
): TStockLevel => {
  const warning = product.warningQuantity ?? 0;
  if (!product.isActive || warning <= 0 || quantity > warning) return null;
  const hasHeldIt = product.batches?.some((batch) =>
    batch.ShopStock?.some((stock) => stock.shop?.name === shopName)
  );
  if (!hasHeldIt) return null;
  return quantity <= 0 ? 'out' : 'low';
};

const StockBadge = ({ level }: { level: TStockLevel }) =>
  level && (
    <span className='shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300'>
      {level === 'out' ? 'Out of stock' : 'Low stock'}
    </span>
  );

export const productColumns: ColumnDef<IProduct>[] = [
  {
    accessorKey: 'productCode',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Code' />
    ),
    cell: ({ cell }) => <div>{cell.getValue<IProduct['productCode']>()}</div>,
    enableColumnFilter: true
  },
  {
    accessorKey: 'name',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Product Name' />
    ),
    cell: ({ cell, row }) => (
      <div className='flex items-center gap-2'>
        <Package className='text-muted-foreground h-4 w-4' />
        {cell.getValue<IProduct['name']>()}
        <StockBadge level={getTotalLevel(row.original)} />
      </div>
    ),
    enableColumnFilter: true
  },
  {
    id: 'brand',
    accessorFn: (product) => product.brand?.name ?? '',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Brand' />
    ),
    cell: ({ row }) => row.original.brand?.name || '-'
  },
  {
    id: 'shopStocks',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Shop Stock' />
    ),
    cell: ({ row }) => {
      const shopStocks = row.original.stockSummary.shopStocks;
      return (
        <div className='space-y-1'>
          {Object.entries(shopStocks).map(([shopName, stockInfo]) => {
            const quantity = stockInfo.quantity || 0;
            const level = getShopLevel(row.original, shopName, quantity);
            return (
              <div
                key={shopName}
                className={`flex items-center gap-1 text-sm ${level ? 'text-red-600 dark:text-red-400' : ''}`}
              >
                <ShoppingCart
                  className={`h-3 w-3 ${level ? '' : 'text-blue-500'}`}
                />
                <span className='font-medium'>{shopName}:</span>
                <span
                  className={`ml-1 ${level ? 'font-bold' : 'text-muted-foreground'}`}
                >
                  {quantity}
                </span>
                <span className='text-muted-foreground ml-1'>
                  {stockInfo.branchName || ''}
                </span>
                {level && (
                  <span className='text-xs font-semibold'>
                    {level === 'out' ? 'Out' : 'Low'}
                  </span>
                )}
              </div>
            );
          })}
          {Object.keys(shopStocks).length === 0 && (
            <span className='text-muted-foreground text-sm'>No stock</span>
          )}
        </div>
      );
    },
    enableSorting: false,
    enableColumnFilter: false
  },
  {
    id: 'storeStocks',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Store Stock' />
    ),
    cell: ({ row }) => {
      const storeStocks = row.original.stockSummary.storeStocks;
      return (
        <div className='space-y-1'>
          {Object.entries(storeStocks).map(([storeName, stockInfo]) => (
            <div key={storeName} className='text-sm'>
              <div className='flex items-center gap-1'>
                <Store className='h-3 w-3 text-green-500' />
                <span className='font-medium'>{storeName}:</span>
                <span className='text-muted-foreground ml-1'>
                  {stockInfo.quantity || 0}
                </span>
                <span className='text-muted-foreground ml-1'>
                  {stockInfo.branchName || ''}
                </span>
              </div>
            </div>
          ))}
          {Object.keys(storeStocks).length === 0 && (
            <span className='text-muted-foreground text-sm'>No stock</span>
          )}
        </div>
      );
    },
    enableSorting: false,
    enableColumnFilter: false
  },
  {
    id: 'totalStock',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Branch Stock Summary' />
    ),
    cell: ({ row }) => {
      const { shopStocks, storeStocks } = row.original.stockSummary;

      // Separate shop and store stocks by branch
      const shopBranchTotals: Record<string, number> = {};
      const storeBranchTotals: Record<string, number> = {};
      const combinedBranchTotals: Record<string, number> = {};

      // Process shop stocks by branch
      Object.entries(shopStocks).forEach(([, stockInfo]) => {
        const branchName = stockInfo.branchName || 'Unknown Branch';
        const quantity = stockInfo.quantity || 0;

        shopBranchTotals[branchName] =
          (shopBranchTotals[branchName] || 0) + quantity;
        combinedBranchTotals[branchName] =
          (combinedBranchTotals[branchName] || 0) + quantity;
      });

      // Process store stocks by branch
      Object.entries(storeStocks).forEach(([, stockInfo]) => {
        const branchName = stockInfo.branchName || 'Unknown Branch';
        const quantity = stockInfo.quantity || 0;

        storeBranchTotals[branchName] =
          (storeBranchTotals[branchName] || 0) + quantity;
        combinedBranchTotals[branchName] =
          (combinedBranchTotals[branchName] || 0) + quantity;
      });

      // Get all unique branches
      const allBranches = Array.from(
        new Set([
          ...Object.keys(shopBranchTotals),
          ...Object.keys(storeBranchTotals)
        ])
      ).sort();

      const totalCombined = Object.values(combinedBranchTotals).reduce(
        (sum, qty) => sum + qty,
        0
      );

      return (
        <div className='space-y-3'>
          {/* Branch-wise breakdown */}
          {allBranches.length > 0 ? (
            <div className='space-y-2'>
              {allBranches.map((branchName) => {
                const shopQty = shopBranchTotals[branchName] || 0;
                const storeQty = storeBranchTotals[branchName] || 0;
                const combinedQty = combinedBranchTotals[branchName] || 0;

                return (
                  <div key={branchName} className='space-y-1'>
                    {/* Branch Header */}
                    <div className='flex items-center justify-between'>
                      <div className='flex items-center gap-2'>
                        <Package className='h-3 w-3 text-amber-500' />
                        <span className='text-sm font-medium'>
                          {branchName}
                        </span>
                      </div>
                      <span className='text-sm font-bold'>{combinedQty}</span>
                    </div>

                    {/* Shop and Store breakdown */}
                    <div className='text-muted-foreground ml-5 space-y-1 text-xs'>
                      {shopQty > 0 && (
                        <div className='flex items-center justify-between'>
                          <div className='flex items-center gap-1'>
                            <ShoppingCart className='h-2.5 w-2.5 text-blue-500' />
                            <span>Shops:</span>
                          </div>
                          <span>{shopQty}</span>
                        </div>
                      )}
                      {storeQty > 0 && (
                        <div className='flex items-center justify-between'>
                          <div className='flex items-center gap-1'>
                            <Store className='h-2.5 w-2.5 text-green-500' />
                            <span>Stores:</span>
                          </div>
                          <span>{storeQty}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <span className='text-muted-foreground text-sm'>
              No stock in any branch
            </span>
          )}

          {/* Summary Totals */}
          <div className='space-y-2 border-t pt-2'>
            <div className='flex items-center justify-between border-t pt-2 text-sm font-bold'>
              <div className='flex items-center gap-2'>
                <Package className='h-3 w-3 text-amber-500' />
                <span>Total :</span>
              </div>
              <span
                className={`text-lg ${getTotalLevel(row.original) ? 'text-red-600 dark:text-red-400' : ''}`}
              >
                {totalCombined}
              </span>
            </div>
          </div>
        </div>
      );
    },
    enableSorting: true,
    sortingFn: (rowA, rowB) => {
      const getTotalStock = (row: any) => {
        const { shopStocks, storeStocks } = row.original.stockSummary;
        let total = 0;

        Object.values(shopStocks).forEach((stockInfo: any) => {
          total += stockInfo.quantity || 0;
        });

        Object.values(storeStocks).forEach((stockInfo: any) => {
          total += stockInfo.quantity || 0;
        });

        return total;
      };

      const totalA = getTotalStock(rowA);
      const totalB = getTotalStock(rowB);
      return totalA - totalB;
    },
    enableColumnFilter: false
  },
  {
    accessorKey: 'createdAt',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title='Created At' />
    ),
    cell: ({ cell }) => {
      const date = cell.getValue<IProduct['createdAt']>();
      return (
        <div className='text-muted-foreground flex items-center gap-1 text-sm'>
          <CalendarDays className='h-4 w-4' />
          {date ? new Date(date).toLocaleDateString() : '-'}
        </div>
      );
    },
    enableColumnFilter: false
  },
  {
    id: 'actions',
    cell: ({ row }) => <ProductCellAction data={row.original} />
  }
];
