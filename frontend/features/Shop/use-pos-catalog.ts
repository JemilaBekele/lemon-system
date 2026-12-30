/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { getCategories, getSubCategories } from '@/service/Category';
import { TopProducts } from '@/service/Product';

/**
 * Products and categories for the POS screen (new order and edit order),
 * filtered by the search in the page address.
 */
export function usePosCatalog() {
  const searchParams = useSearchParams();
  const searchTerm = searchParams?.get('searchTerm') || '';
  const categoryName = searchParams?.get('categoryName') || '';
  const subCategoryName = searchParams?.get('subCategoryName') || '';

  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [subCategories, setSubCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // A slow answer for an older search must not replace a newer one
    let cancelled = false;
    Promise.all([
      TopProducts({
        searchTerm: searchTerm || undefined,
        categoryName: categoryName || undefined,
        subCategoryName: subCategoryName || undefined
      }),
      getCategories(),
      getSubCategories()
    ])
      .then(([productsData, categoriesData, subCategoriesData]) => {
        if (cancelled) return;
        setProducts(productsData || []);
        setCategories(categoriesData || []);
        setSubCategories(subCategoriesData || []);
      })
      .catch((error) => {
        console.error('Error fetching data:', error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [searchTerm, categoryName, subCategoryName]);

  return {
    products,
    categories,
    subCategories,
    loading,
    searchTerm,
    categoryName,
    subCategoryName
  };
}
