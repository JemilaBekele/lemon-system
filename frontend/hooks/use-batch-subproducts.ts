import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ISubProduct } from '@/models/Product';
import { getSubProductsByProductId } from '@/service/Product';

/**
 * Subproducts a batch of this product can be assigned to: the active ones,
 * plus `currentId` (the batch's own) even if it was deactivated since.
 */
export function useBatchSubProducts(productId?: string, currentId?: string) {
  // Keyed by product so a slow answer for a previous product is never used
  const [result, setResult] = useState<{
    productId: string;
    items: ISubProduct[];
  } | null>(null);

  useEffect(() => {
    if (!productId) return;

    let cancelled = false;
    getSubProductsByProductId(productId)
      .then((data) => {
        if (!cancelled) setResult({ productId, items: data || [] });
      })
      .catch(() => {
        // The API still rejects a batch whose subproduct is missing
        if (cancelled) return;
        setResult({ productId, items: [] });
        toast.error('Failed to load subproducts');
      });

    return () => {
      cancelled = true;
    };
  }, [productId]);

  const current = result?.productId === productId ? result : null;

  return {
    subProducts: (current?.items ?? []).filter(
      (subProduct) => subProduct.isActive || subProduct.id === currentId
    ),
    loadingSubProducts: !!productId && !current
  };
}
