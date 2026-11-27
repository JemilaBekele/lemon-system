import type { ISellItem } from '@/models/Sell';

// Scan-to-pack for online orders (same rules as the store app): every unit
// must be scanned with its line's barcode. A wrong item or one too many is
// refused and never counted.

/** Scanned units per sale line id. */
export type ScanCounts = Record<string, number>;

export type ScanResult =
  | { kind: 'ok'; itemId: string; label: string; scanned: number; needed: number }
  | { kind: 'too-many'; itemId: string; label: string; needed: number }
  | { kind: 'not-in-order'; code: string };

export const normalizeCode = (code: string) => String(code ?? '').trim();

/** The barcode a line must be scanned with: its variant's, else its product's. */
export const expectedBarcode = (item: ISellItem): string | null =>
  (item.subProductId ? item.subProduct?.barcode : item.product?.barcode) || null;

export const lineLabel = (item: ISellItem) =>
  item.subProduct?.name
    ? `${item.product?.name || 'Item'} (${item.subProduct.name})`
    : item.product?.name || 'Item';

export const packableItems = (items: ISellItem[] = []) =>
  items.filter((item) => (item.itemSaleStatus || 'PENDING') === 'PENDING');

export const applyScan = (
  items: ISellItem[],
  counts: ScanCounts,
  rawCode: string
): { counts: ScanCounts; result: ScanResult } => {
  const code = normalizeCode(rawCode);
  const lines = packableItems(items).filter(
    (item) => expectedBarcode(item) === code
  );
  if (lines.length === 0) {
    return { counts, result: { kind: 'not-in-order', code } };
  }
  const open = lines.find((item) => (counts[item.id] || 0) < item.quantity);
  if (!open) {
    return {
      counts,
      result: {
        kind: 'too-many',
        itemId: lines[0].id,
        label: lineLabel(lines[0]),
        needed: lines.reduce((sum, l) => sum + l.quantity, 0)
      }
    };
  }
  const scanned = (counts[open.id] || 0) + 1;
  return {
    counts: { ...counts, [open.id]: scanned },
    result: {
      kind: 'ok',
      itemId: open.id,
      label: lineLabel(open),
      scanned,
      needed: open.quantity
    }
  };
};

export const scanProgress = (items: ISellItem[], counts: ScanCounts) => {
  const lines = packableItems(items);
  const needed = lines.reduce((sum, l) => sum + l.quantity, 0);
  const scanned = lines.reduce(
    (sum, l) => sum + Math.min(counts[l.id] || 0, l.quantity),
    0
  );
  return { scanned, needed, complete: needed > 0 && scanned === needed };
};

/** The codes to send with a delivered line: its barcode once per scanned unit. */
export const scannedCodesFor = (item: ISellItem, counts: ScanCounts) => {
  const code = expectedBarcode(item);
  return code ? Array<string>(counts[item.id] || 0).fill(code) : [];
};
