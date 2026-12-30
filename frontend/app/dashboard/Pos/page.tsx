'use client';

import FormCardSkeleton from '@/components/form-card-skeleton';
import PageContainer from '@/components/layout/page-container';
import { ProductSearch } from '@/features/Shop/list';
import { usePosCatalog } from '@/features/Shop/use-pos-catalog';

export default function Page() {
  const {
    products,
    categories,
    subCategories,
    loading,
    searchTerm,
    categoryName,
    subCategoryName
  } = usePosCatalog();

  if (loading) {
    return (
      <PageContainer scrollable>
        <div className='flex-1 space-y-4'>
          <FormCardSkeleton />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer scrollable>
      <div className='flex-1 space-y-4'>
        <ProductSearch
          products={products}
          categories={categories}
          subCategories={subCategories}
          initialSearchTerm={searchTerm}
          initialCategoryName={categoryName}
          initialSubCategoryName={subCategoryName}
        />
      </div>
    </PageContainer>
  );
}
