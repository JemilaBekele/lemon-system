import type { ISellItem } from '@/models/Sell';

// Scan-to-pack (the store app has the same rules). Every unit
// is scanned with the label of its batch, so one scan proves the item and
// says which batch it is taken from. A wrong item, a batch this shop does not
// have, or one too many is refused and never counted.

/** A batch a line can be filled from (see /barcodes/pack on the server). */
export interface PackBatch {
  batchId: string;
  batchNumber: string;
  barcode: string | null;
  expiryDate: string | null;
  available: number;
}

/** Batches per sale line id, soonest expiry first. */
export type PackBatches = Record<string, PackBatch[]>;

/** Scanned units per sale line id, per batch id. */
export type ScanCounts = Record<string, Record<string, number>>;

export type ScanResult =
  | {
      kind: 'ok';
      itemId: string;
      label: string;
      batchNumber: string;
      scanned: number;
      needed: number;
      /** Another batch in this shop that expires sooner */
      sooner: PackBatch | null;
    }
  | { kind: 'too-many'; label: string; needed: number }
  | { kind: 'no-stock'; label: string; batchNumber: string; available: number }
  | { kind: 'not-in-order'; code: string };

/** What the server says a refused barcode is. */
export interface FoundBarcode {
  product: { id: string; name: string };
  subProduct: { id: string; name: string } | null;
  batch?: { batchNumber: string } | null;
}

export const normalizeCode = (code: string) => String(code ?? '').trim();

export const lineLabel = (item: ISellItem) =>
  item.subProduct?.name
    ? `${item.product?.name || 'Item'} (${item.subProduct.name})`
    : item.product?.name || 'Item';

/** Lines still to pack (pending). */
export const packableItems = (items: ISellItem[] = []) =>
  items.filter((item) => (item.itemSaleStatus || 'PENDING') === 'PENDING');

/** Units scanned for a line, over all its batches. */
export const scannedCount = (counts: ScanCounts, itemId: string) =>
  Object.values(counts[itemId] || {}).reduce((sum, n) => sum + n, 0);

export const isFullyScanned = (item: ISellItem, counts: ScanCounts) =>
  item.quantity > 0 && scannedCount(counts, item.id) === item.quantity;

const expiryTime = (batch: PackBatch) =>
  batch.expiryDate ? new Date(batch.expiryDate).getTime() : Infinity;

/** Apply one scan. The counts change only when the scan is accepted. */
export const applyScan = (
  items: ISellItem[],
  batches: PackBatches,
  counts: ScanCounts,
  rawCode: string
): { counts: ScanCounts; result: ScanResult } => {
  const code = normalizeCode(rawCode);
  const pending = packableItems(items);
  const matches = pending.flatMap((item) => {
    const batch = (batches[item.id] || []).find((b) => b.barcode === code);
    return code && batch ? [{ item, batch }] : [];
  });
  if (matches.length === 0) {
    return { counts, result: { kind: 'not-in-order', code } };
  }

  const open = matches.filter(
    ({ item }) => scannedCount(counts, item.id) < item.quantity
  );
  if (open.length === 0) {
    return {
      counts,
      result: {
        kind: 'too-many',
        label: lineLabel(matches[0].item),
        needed: matches.reduce((sum, { item }) => sum + item.quantity, 0)
      }
    };
  }

  // What the shop still has of a batch after this order's earlier scans
  const left = (item: ISellItem, batch: PackBatch) =>
    batch.available -
    pending
      .filter((other) => other.shopId === item.shopId)
      .reduce((sum, other) => sum + (counts[other.id]?.[batch.batchId] || 0), 0);

  const hit = open.find(({ item, batch }) => left(item, batch) > 0);
  if (!hit) {
    const { item, batch } = open[0];
    return {
      counts,
      result: {
        kind: 'no-stock',
        label: lineLabel(item),
        batchNumber: batch.batchNumber,
        available: batch.available
      }
    };
  }

  const { item, batch } = hit;
  const sooner =
    batches[item.id].find(
      (other) => expiryTime(other) < expiryTime(batch) && left(item, other) > 0
    ) || null;
  const line = counts[item.id] || {};
  const next = {
    ...counts,
    [item.id]: { ...line, [batch.batchId]: (line[batch.batchId] || 0) + 1 }
  };
  return {
    counts: next,
    result: {
      kind: 'ok',
      itemId: item.id,
      label: lineLabel(item),
      batchNumber: batch.batchNumber,
      scanned: scannedCount(next, item.id),
      needed: item.quantity,
      sooner
    }
  };
};

/** Take one scanned unit of a batch back out. */
export const removeScan = (
  counts: ScanCounts,
  itemId: string,
  batchId: string
): ScanCounts => {
  const { [batchId]: current = 0, ...others } = counts[itemId] || {};
  if (current <= 0) return counts;
  return {
    ...counts,
    [itemId]: current > 1 ? { ...others, [batchId]: current - 1 } : others
  };
};

/** Total units scanned / needed across the pending lines. */
export const scanProgress = (items: ISellItem[], counts: ScanCounts) => {
  const lines = packableItems(items);
  const needed = lines.reduce((sum, l) => sum + l.quantity, 0);
  const scanned = lines.reduce((sum, l) => sum + scannedCount(counts, l.id), 0);
  return { scanned, needed, complete: needed > 0 && scanned === needed };
};

/** The batches scanned for a line. */
export const scannedBatches = (
  itemId: string,
  batches: PackBatches,
  counts: ScanCounts
) =>
  Object.entries(counts[itemId] || {}).map(([batchId, quantity]) => {
    const batch = (batches[itemId] || []).find((b) => b.batchId === batchId);
    return {
      batchId,
      quantity,
      batchNumber: batch?.batchNumber || batchId.slice(-6),
      barcode: batch?.barcode || ''
    };
  });

/** What to send for delivery: every fully scanned line with its batches. */
export const deliveryItemsFor = (
  items: ISellItem[],
  batches: PackBatches,
  counts: ScanCounts
) =>
  packableItems(items)
    .filter((item) => isFullyScanned(item, counts))
    .map((item) => {
      const scanned = scannedBatches(item.id, batches, counts);
      return {
        itemId: item.id,
        batches: scanned.map(({ batchId, quantity }) => ({ batchId, quantity })),
        scannedCodes: scanned.flatMap(({ barcode, quantity }) =>
          Array<string>(quantity).fill(barcode)
        )
      };
    });

/** Message for a barcode that matches no line of the order. */
export const refusedMessage = (
  items: ISellItem[],
  found: FoundBarcode | null,
  code: string
): { title: string; detail: string } => {
  if (!found) {
    return { title: 'WRONG ITEM', detail: `Unknown barcode ${code}. Take it out.` };
  }
  const name = found.subProduct
    ? `${found.product.name} (${found.subProduct.name})`
    : found.product.name;
  const inOrder = packableItems(items).some(
    (item) =>
      item.productId === found.product.id &&
      (!item.subProductId || item.subProductId === found.subProduct?.id)
  );
  if (!inOrder) {
    return {
      title: 'WRONG ITEM',
      detail: `This is ${name}. It is not in this order. Take it out.`
    };
  }
  if (!found.batch) {
    return {
      title: 'OLD LABEL',
      detail: `This label does not say which batch it is. Scan the batch label of ${name}.`
    };
  }
  return {
    title: 'BATCH NOT IN THIS SHOP',
    detail: `The system has no stock of batch ${found.batch.batchNumber} of ${name} in this shop. Use another batch.`
  };
};

export const formatExpiry = (date: string | null) =>
  date
    ? new Date(date).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      })
    : 'no expiry';
