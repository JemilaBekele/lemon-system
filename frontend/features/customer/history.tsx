'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import FormCardSkeleton from '@/components/form-card-skeleton';
import { PermissionGuard } from '@/components/PermissionGuard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { formatDate } from '@/lib/format';
import { ICustomerHistory, ICustomerOrder } from '@/models/customer';
import { getCustomerHistory } from '@/service/customer';
import { PERMISSIONS } from '@/stores/permissions';

const PAGE_SIZE = 10;

const number = (value: number) => value.toLocaleString('en-US');
const money = (value: number) =>
  `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} birr`;
const day = (value?: string | null) =>
  value ? formatDate(value, { month: 'short' }) : '-';

const STATUS: Record<string, { label: string; className: string }> = {
  NOT_APPROVED: {
    label: 'Not approved',
    className: 'bg-amber-100 text-amber-800'
  },
  APPROVED: { label: 'Approved', className: 'bg-blue-100 text-blue-800' },
  PARTIALLY_DELIVERED: {
    label: 'Partly delivered',
    className: 'bg-purple-100 text-purple-800'
  },
  DELIVERED: { label: 'Delivered', className: 'bg-green-100 text-green-800' },
  CANCELLED: { label: 'Cancelled', className: 'bg-red-100 text-red-800' },
  RETURNED: { label: 'Returned', className: 'bg-gray-200 text-gray-800' }
};

function Stat({
  label,
  value,
  note
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <Card>
      <CardContent className='space-y-1'>
        <p className='text-muted-foreground text-sm'>{label}</p>
        <p className='text-2xl font-bold'>{value}</p>
        {note && <p className='text-muted-foreground text-xs'>{note}</p>}
      </CardContent>
    </Card>
  );
}

function OrderLines({ order }: { order: ICustomerOrder }) {
  return (
    <div className='space-y-3 p-2'>
      <ul className='divide-y'>
        {order.items.map((item) => (
          <li key={item.id} className='flex justify-between gap-4 py-2'>
            <div>
              <p className='font-medium whitespace-normal'>{item.name}</p>
              <p className='text-muted-foreground text-xs'>
                {[item.code, item.shop].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className='shrink-0 text-right'>
              <p>{money(item.totalPrice)}</p>
              <p className='text-muted-foreground text-xs'>
                {number(item.quantity)} × {money(item.unitPrice)}
              </p>
            </div>
          </li>
        ))}
        {order.corrections.map((item) => (
          <li key={item.id} className='flex justify-between gap-4 py-2'>
            <div>
              <p className='font-medium whitespace-normal'>{item.name}</p>
              <p className='text-xs text-amber-700 dark:text-amber-400'>
                {item.quantity < 0 ? 'Returned' : 'Added after the sale'}
              </p>
            </div>
            <div className='shrink-0 text-right'>
              <p>{money(item.totalPrice)}</p>
              <p className='text-muted-foreground text-xs'>
                {number(Math.abs(item.quantity))} × {money(item.unitPrice)}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className='text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-sm'>
        <span>
          {[
            order.seller && `Sold by ${order.seller}`,
            order.source === 'ECOMMERCE' &&
              `Online order ${order.externalOrderNumber || ''}`.trim(),
            order.discount > 0 && `Discount ${money(order.discount)}`
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <PermissionGuard
          requiredPermission={PERMISSIONS.SELL.VIEW_ALL.name}
          fallback='hide'
        >
          <Button asChild variant='outline' size='sm'>
            <Link href={`/dashboard/Sell/view?id=${order.id}`}>
              Open full order
            </Link>
          </Button>
        </PermissionGuard>
      </div>
    </div>
  );
}

export default function CustomerHistory({
  customerId
}: {
  customerId: string;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ICustomerHistory | null>(null);
  const [failedPage, setFailedPage] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [openOrder, setOpenOrder] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCustomerHistory(customerId, { page, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setFailedPage(null);
      })
      .catch(() => {
        if (!cancelled) setFailedPage(page);
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, page, attempt]);

  if (failedPage === page)
    return (
      <div className='space-y-3'>
        <p className='text-destructive text-sm'>
          Could not load this customer&apos;s history.
        </p>
        <Button
          variant='outline'
          onClick={() => {
            setFailedPage(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  if (!data) return <FormCardSkeleton />;

  const { customer, summary, topProducts, orders, totalOrders } = data;
  const pageCount = Math.max(1, Math.ceil(totalOrders / PAGE_SIZE));
  const isLoadingPage = data.page !== page;
  const notCounted = [
    summary.waitingApproval > 0 &&
      `${number(summary.waitingApproval)} not approved yet`,
    summary.cancelledOrReturned > 0 &&
      `${number(summary.cancelledOrReturned)} cancelled or returned`
  ].filter(Boolean);

  return (
    <div className='w-full space-y-4'>
      <div>
        <Button asChild variant='ghost' size='sm' className='-ml-2'>
          <Link href='/dashboard/customer'>
            <ArrowLeft className='h-4 w-4' /> Customers
          </Link>
        </Button>
        <h2 className='text-2xl font-bold'>{customer.name}</h2>
        <p className='text-muted-foreground text-sm'>
          {[
            customer.companyName,
            customer.phone1,
            customer.phone2,
            customer.tinNumber && `TIN ${customer.tinNumber}`,
            customer.address
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        <Stat
          label='Times bought'
          value={number(summary.purchases)}
          note={
            summary.firstPurchase
              ? `First bought ${day(summary.firstPurchase)}`
              : 'No approved purchase yet'
          }
        />
        <Stat
          label='Items bought'
          value={number(summary.itemsBought)}
          note={`${number(summary.differentProducts)} different products`}
        />
        <Stat
          label='Total spent'
          value={money(summary.totalSpent)}
          note={`About ${money(summary.averageSpent)} each time`}
        />
        <Stat label='Last bought' value={day(summary.lastPurchase)} />
      </div>
      {notCounted.length > 0 && (
        <p className='text-muted-foreground text-sm'>
          Not counted above: {notCounted.join(', ')}.
        </p>
      )}

      <div className='grid grid-cols-1 items-start gap-4 xl:grid-cols-3 *:min-w-0'>
        <Card className='xl:col-span-2'>
          <CardHeader>
            <CardTitle>Recent orders ({number(totalOrders)})</CardTitle>
          </CardHeader>
          <CardContent className='space-y-4'>
            {totalOrders === 0 ? (
              <p className='text-muted-foreground text-sm'>No orders yet.</p>
            ) : (
              <Table className={isLoadingPage ? 'opacity-50' : undefined}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className='text-right'>Items</TableHead>
                    <TableHead className='text-right'>Total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => {
                    const isOpen = openOrder === order.id;
                    const status = STATUS[order.saleStatus];
                    return (
                      <Fragment key={order.id}>
                        <TableRow>
                          <TableCell>
                            <button
                              type='button'
                              className='flex items-center gap-1 font-medium hover:underline'
                              aria-expanded={isOpen}
                              onClick={() =>
                                setOpenOrder(isOpen ? null : order.id)
                              }
                            >
                              {isOpen ? (
                                <ChevronDown className='h-4 w-4' />
                              ) : (
                                <ChevronRight className='h-4 w-4' />
                              )}
                              {order.invoiceNo}
                            </button>
                          </TableCell>
                          <TableCell>{day(order.saleDate)}</TableCell>
                          <TableCell className='text-right'>
                            {number(order.itemCount)}
                          </TableCell>
                          <TableCell
                            className={`text-right ${order.counted ? '' : 'text-muted-foreground line-through'}`}
                            title={
                              order.counted ? undefined : 'Not in Total spent'
                            }
                          >
                            {money(order.netTotal)}
                          </TableCell>
                          <TableCell>
                            <Badge className={status?.className}>
                              {status?.label || order.saleStatus}
                            </Badge>
                          </TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow className='hover:bg-transparent'>
                            <TableCell colSpan={5} className='bg-muted/40'>
                              <OrderLines order={order} />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            {pageCount > 1 && (
              <div className='flex items-center justify-end gap-2 text-sm'>
                <span>
                  Page {page} of {pageCount}
                </span>
                <Button
                  variant='outline'
                  size='sm'
                  disabled={page <= 1 || isLoadingPage}
                  onClick={() => setPage(page - 1)}
                >
                  Newer
                </Button>
                <Button
                  variant='outline'
                  size='sm'
                  disabled={page >= pageCount || isLoadingPage}
                  onClick={() => setPage(page + 1)}
                >
                  Older
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Buys the most</CardTitle>
          </CardHeader>
          <CardContent>
            {topProducts.length === 0 ? (
              <p className='text-muted-foreground text-sm'>Nothing yet.</p>
            ) : (
              <>
                <ul className='divide-y'>
                  {topProducts.map((product) => (
                    <li
                      key={product.id}
                      className='flex justify-between gap-4 py-2 text-sm'
                    >
                      <div>
                        <p className='font-medium'>{product.name}</p>
                        <p className='text-muted-foreground text-xs'>
                          {product.code}
                        </p>
                      </div>
                      <div className='shrink-0 text-right'>
                        <p>{number(product.quantity)} items</p>
                        <p className='text-muted-foreground text-xs'>
                          {money(product.amount)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className='text-muted-foreground mt-2 text-xs'>
                  Amounts are before any order discount.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
