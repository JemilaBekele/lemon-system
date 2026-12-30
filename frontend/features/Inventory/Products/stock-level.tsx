type TStockLevel = 'out' | 'low' | null;

type TStockItem = {
  isActive: boolean;
  warningQuantity?: number | null;
  totalStock: number;
};

// Same rules as the main dashboard: low = at or below the product's warning
// quantity (0 = no warning set). Inactive items are not marked.
export const getTotalLevel = (item: TStockItem): TStockLevel => {
  if (!item.isActive) return null;
  if (item.totalStock <= 0) return 'out';
  return item.totalStock <= (item.warningQuantity ?? 0) ? 'low' : null;
};

// A shop is only marked for items it has held before
export const getShopLevel = (
  item: Omit<TStockItem, 'totalStock'>,
  quantity: number,
  hasHeldIt: boolean
): TStockLevel => {
  const warning = item.warningQuantity ?? 0;
  if (!item.isActive || !hasHeldIt) return null;
  if (warning <= 0 || quantity > warning) return null;
  return quantity <= 0 ? 'out' : 'low';
};

export const StockBadge = ({ level }: { level: TStockLevel }) =>
  level && (
    <span className='shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300'>
      {level === 'out' ? 'Out of stock' : 'Low stock'}
    </span>
  );
