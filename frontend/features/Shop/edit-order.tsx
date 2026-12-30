'use client';

import { useEffect, useState } from 'react';
import FormCardSkeleton from '@/components/form-card-skeleton';
import { ISell, ISellItem, SaleStatus } from '@/models/Sell';
import { ISubProduct } from '@/models/Product';
import { getProductByShops } from '@/service/Product';
import { getSellById } from '@/service/Sell';
import {
  ProductSearch,
  type CartItem,
  type IProductShopAvailability
} from './list';
import { usePosCatalog } from './use-pos-catalog';

const EDITABLE_STATUSES = [SaleStatus.NOT_APPROVED, SaleStatus.APPROVED];

// A saved sale line as a cart line, with the stock its shop has for it
const toCartItem = async (item: ISellItem, sellId: string) => {
  // If the stock can't be read, the server still checks it on save
  let availableQuantity = item.quantity;
  let options: ISubProduct[] = [];
  try {
    const availability: Partial<IProductShopAvailability> & {
      hasSubProducts?: boolean;
      subProducts?: ISubProduct[];
    } =
      await getProductByShops(
        item.productId,
        item.subProductId || undefined,
        sellId
      );
    if (availability.shops) {
      availableQuantity =
        availability.shops.find((shop) => shop.shopId === item.shopId)
          ?.quantity ?? 0;
    }
    // Only answered this way when the line has no option but needs one
    if (availability.hasSubProducts) options = availability.subProducts ?? [];
  } catch {
    // keep the saved quantity
  }
  return {
    ...item,
    ...(options.length > 0 && {
      product: { ...item.product, subProducts: options },
      needsOption: true
    }),
    subProductId: item.subProductId || undefined,
    subProduct: item.subProduct || undefined,
    selectedPrice: item.unitPrice,
    availableQuantity
  } as CartItem;
};

type TLoadResult =
  | { sell: ISell; cartItems: CartItem[]; error?: undefined }
  | { error: string };

/** Edit a sale on the same screen as a new order (dashboard/Pos). */
export default function EditOrder({
  sellId,
  returnUrl
}: {
  sellId: string;
  returnUrl: string;
}) {
  const catalog = usePosCatalog();
  const [result, setResult] = useState<TLoadResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<TLoadResult> => {
      const sell = await getSellById(sellId);
      if (sell.locked) {
        return {
          error: `Order ${sell.invoiceNo} is locked because the store has opened it. It must be unlocked before it can be edited.`
        };
      }
      if (!EDITABLE_STATUSES.includes(sell.saleStatus)) {
        return {
          error: `Order ${sell.invoiceNo} can no longer be edited (${sell.saleStatus.toLowerCase().replace(/_/g, ' ')}).`
        };
      }
      const cartItems = await Promise.all(
        (sell.items ?? []).map((item) => toCartItem(item, sellId))
      );
      return { sell, cartItems };
    };

    load()
      .catch(
        (error): TLoadResult => ({
          error: error?.response?.data?.message || 'Failed to load the order.'
        })
      )
      .then((loaded) => {
        if (!cancelled) setResult(loaded);
      });

    return () => {
      cancelled = true;
    };
  }, [sellId]);

  if (result?.error !== undefined)
    return <p className='text-destructive text-sm'>{result.error}</p>;
  if (!result || catalog.loading) return <FormCardSkeleton />;

  return (
    <ProductSearch
      products={catalog.products}
      categories={catalog.categories}
      subCategories={catalog.subCategories}
      initialSearchTerm={catalog.searchTerm}
      initialCategoryName={catalog.categoryName}
      initialSubCategoryName={catalog.subCategoryName}
      edit={{ sell: result.sell, cartItems: result.cartItems, returnUrl }}
    />
  );
}
