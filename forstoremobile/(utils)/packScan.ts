import type { SellItem } from './types';

// Scan-to-pack for online orders: every unit must be scanned with its line's
// barcode. A wrong item or one too many is refused (never counted).

/** Scanned units per sale line id. */
export type ScanCounts = Record<string, number>;

export type ScanResult =
  | { kind: 'ok'; itemId: string; label: string; scanned: number; needed: number }
  | { kind: 'too-many'; itemId: string; label: string; needed: number }
  | { kind: 'not-in-order'; code: string };

export const normalizeCode = (code: string) => String(code ?? '').trim();

/** The barcode a line must be scanned with: its variant's, else its product's. */
export const expectedBarcode = (item: SellItem): string | null =>
  (item.subProductId ? item.subProduct?.barcode : item.product?.barcode) || null;

export const lineLabel = (item: SellItem) =>
  item.subProduct?.name
    ? `${item.product?.name || 'Item'} (${item.subProduct.name})`
    : item.product?.name || 'Item';

/** Lines still to pack (pending). */
export const packableItems = (items: SellItem[] = []) =>
  items.filter((item) => (item.itemSaleStatus || 'PENDING') === 'PENDING');

/**
 * Apply one scan. Matches the first pending line with this barcode that still
 * needs units; returns the new counts (unchanged unless the scan is accepted).
 */
export const applyScan = (
  items: SellItem[],
  counts: ScanCounts,
  rawCode: string,
): { counts: ScanCounts; result: ScanResult } => {
  const code = normalizeCode(rawCode);
  const lines = packableItems(items).filter((item) => expectedBarcode(item) === code);
  if (lines.length === 0) {
    return { counts, result: { kind: 'not-in-order', code } };
  }
  const open = lines.find((item) => (counts[item.id] || 0) < item.quantity);
  if (!open) {
    const first = lines[0];
    return {
      counts,
      result: {
        kind: 'too-many',
        itemId: first.id,
        label: lineLabel(first),
        needed: lines.reduce((sum, l) => sum + l.quantity, 0),
      },
    };
  }
  const scanned = (counts[open.id] || 0) + 1;
  return {
    counts: { ...counts, [open.id]: scanned },
    result: { kind: 'ok', itemId: open.id, label: lineLabel(open), scanned, needed: open.quantity },
  };
};

/** Total units scanned / needed across the pending lines. */
export const scanProgress = (items: SellItem[], counts: ScanCounts) => {
  const lines = packableItems(items);
  const needed = lines.reduce((sum, l) => sum + l.quantity, 0);
  const scanned = lines.reduce((sum, l) => sum + Math.min(counts[l.id] || 0, l.quantity), 0);
  return { scanned, needed, complete: needed > 0 && scanned === needed };
};

/** The codes to send with a delivered line: its barcode once per scanned unit. */
export const scannedCodesFor = (item: SellItem, counts: ScanCounts): string[] => {
  const code = expectedBarcode(item);
  return code ? Array(counts[item.id] || 0).fill(code) : [];
};
