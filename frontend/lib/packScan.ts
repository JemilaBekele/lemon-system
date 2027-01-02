import type { ISellItem } from '@/models/Sell';

// Delivering a sale: for each line the store picks batches of its shop and how
// many of each. A batch is picked by scanning its label or by hand; picking
// fills in what is still missing of the order, and the quantity can then be
// changed. Less than ordered is a partial delivery (the rest stays pending).
// Never more than ordered, and never more than the shop has of a batch.
// The website and the store app have the same rules (packScan.ts in both).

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

/** Picked quantity per sale line id, per batch id. */
export type Picks = Record<string, Record<string, number>>;

export type ScanResult =
  | {
      kind: 'ok';
      itemId: string;
      label: string;
      batchNumber: string;
      quantity: number;
      picked: number;
      needed: number;
      /** Another batch in this shop that expires sooner */
      sooner: PackBatch | null;
    }
  | { kind: 'already'; label: string; batchNumber: string; quantity: number }
  | { kind: 'full'; label: string; batchNumber: string; needed: number }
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

/** Lines still to deliver (pending). */
export const packableItems = (items: ISellItem[] = []) =>
  items.filter((item) => (item.itemSaleStatus || 'PENDING') === 'PENDING');

/** Units picked for a line, over all its batches. */
export const pickedCount = (picks: Picks, itemId: string) =>
  Object.values(picks[itemId] || {}).reduce((sum, n) => sum + n, 0);

const expiryTime = (batch: PackBatch) =>
  batch.expiryDate ? new Date(batch.expiryDate).getTime() : Infinity;

/**
 * What the shop still has of a batch after all picks of this order. Lines of
 * the same shop share it. Negative: more is picked than the shop has now.
 */
const batchLeft = (
  items: ISellItem[],
  item: ISellItem,
  batch: PackBatch,
  picks: Picks
) =>
  batch.available -
  packableItems(items)
    .filter((other) => other.shopId === item.shopId)
    .reduce((sum, other) => sum + (picks[other.id]?.[batch.batchId] || 0), 0);

/** The batches of a line with the shop's stock and what is picked of each. */
export const batchStock = (
  item: ISellItem,
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks
) =>
  (batches[item.id] || []).map((batch) => ({
    ...batch,
    picked: picks[item.id]?.[batch.batchId] || 0,
    left: batchLeft(items, item, batch, picks)
  }));

/**
 * Set how many units of a batch a line takes. Lowered to what is allowed;
 * `limit` says why: the line is full, or the shop has no more.
 */
export const setPick = (
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks,
  itemId: string,
  batchId: string,
  wanted: number
): { picks: Picks; quantity: number; limit: 'ordered' | 'stock' | null } => {
  const item = items.find((i) => i.id === itemId);
  const batch = (batches[itemId] || []).find((b) => b.batchId === batchId);
  const { [batchId]: current = 0, ...others } = picks[itemId] || {};
  const whole = Math.max(0, Math.floor(Number(wanted) || 0));
  // A batch that is sold out can only be taken off
  const maxStock =
    item && batch ? Math.max(0, batchLeft(items, item, batch, picks) + current) : 0;
  const maxOrdered = item
    ? Math.max(0, item.quantity - (pickedCount(picks, itemId) - current))
    : 0;
  const quantity = Math.min(whole, maxStock, maxOrdered);
  let limit: 'ordered' | 'stock' | null = null;
  if (quantity < whole) limit = maxStock < maxOrdered ? 'stock' : 'ordered';
  return {
    picks: {
      ...picks,
      [itemId]: quantity > 0 ? { ...others, [batchId]: quantity } : others
    },
    quantity,
    limit
  };
};

/** Pick a batch for all that is still missing of the line. */
export const fillPick = (
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks,
  itemId: string,
  batchId: string
) => {
  const needed = items.find((i) => i.id === itemId)?.quantity || 0;
  const current = picks[itemId]?.[batchId] || 0;
  return setPick(
    items,
    batches,
    picks,
    itemId,
    batchId,
    needed - pickedCount(picks, itemId) + current
  );
};

/** Apply one scan of a batch label: picks that batch for what is missing. */
export const applyScan = (
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks,
  rawCode: string
): { picks: Picks; result: ScanResult } => {
  const code = normalizeCode(rawCode);
  const matches = packableItems(items).flatMap((item) => {
    const batch = (batches[item.id] || []).find((b) => b.barcode === code);
    return code && batch ? [{ item, batch }] : [];
  });
  if (matches.length === 0) {
    return { picks, result: { kind: 'not-in-order', code } };
  }

  const open = matches.filter(
    ({ item, batch }) =>
      !picks[item.id]?.[batch.batchId] &&
      pickedCount(picks, item.id) < item.quantity
  );
  if (open.length === 0) {
    const taken = matches.find(
      ({ item, batch }) => picks[item.id]?.[batch.batchId]
    );
    const { item, batch } = taken || matches[0];
    const line = { label: lineLabel(item), batchNumber: batch.batchNumber };
    return {
      picks,
      result: taken
        ? { kind: 'already', ...line, quantity: picks[item.id][batch.batchId] }
        : { kind: 'full', ...line, needed: item.quantity }
    };
  }

  const hit = open.find(
    ({ item, batch }) => batchLeft(items, item, batch, picks) > 0
  );
  if (!hit) {
    const { item, batch } = open[0];
    return {
      picks,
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
      (other) =>
        expiryTime(other) < expiryTime(batch) &&
        batchLeft(items, item, other, picks) > 0
    ) || null;
  const next = fillPick(items, batches, picks, item.id, batch.batchId);
  return {
    picks: next.picks,
    result: {
      kind: 'ok',
      itemId: item.id,
      label: lineLabel(item),
      batchNumber: batch.batchNumber,
      quantity: next.quantity,
      picked: pickedCount(next.picks, item.id),
      needed: item.quantity,
      sooner
    }
  };
};

/** Total units picked / ordered across the pending lines. */
export const pickProgress = (items: ISellItem[], picks: Picks) => {
  const lines = packableItems(items);
  const needed = lines.reduce((sum, l) => sum + l.quantity, 0);
  const picked = lines.reduce((sum, l) => sum + pickedCount(picks, l.id), 0);
  return { picked, needed, complete: needed > 0 && picked === needed };
};

/** The batches picked for a line. */
export const pickedBatches = (
  itemId: string,
  batches: PackBatches,
  picks: Picks
) =>
  Object.entries(picks[itemId] || {}).map(([batchId, quantity]) => ({
    batchId,
    quantity,
    batchNumber:
      (batches[itemId] || []).find((b) => b.batchId === batchId)?.batchNumber ||
      batchId.slice(-6)
  }));

/** What to send for delivery: every line something is picked for. */
export const deliveryItemsFor = (items: ISellItem[], picks: Picks) =>
  packableItems(items)
    .filter((item) => pickedCount(picks, item.id) > 0)
    .map((item) => ({
      itemId: item.id,
      batches: Object.entries(picks[item.id]).map(([batchId, quantity]) => ({
        batchId,
        quantity
      }))
    }));

/**
 * Batches picked for more than the shop has now (the stock can change after
 * picking). `known` names a batch that is sold out and so no longer listed.
 */
export const overStock = (
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks,
  known: PackBatches = batches
) => {
  const wanted = new Map<
    string,
    { label: string; batchNumber: string; picked: number; available: number }
  >();
  packableItems(items).forEach((item) =>
    Object.entries(picks[item.id] || {}).forEach(([batchId, quantity]) => {
      const byId = (b: PackBatch) => b.batchId === batchId;
      const now = (batches[item.id] || []).find(byId);
      const key = `${item.shopId}:${batchId}`;
      const row = wanted.get(key) || {
        label: lineLabel(item),
        batchNumber:
          (now || (known[item.id] || []).find(byId))?.batchNumber ||
          batchId.slice(-6),
        picked: 0,
        available: now?.available || 0
      };
      wanted.set(key, { ...row, picked: row.picked + quantity });
    })
  );
  return [...wanted.values()].filter((row) => row.picked > row.available);
};

/** Lower the picks to what the shop has now. */
export const fitToStock = (
  items: ISellItem[],
  batches: PackBatches,
  picks: Picks
): Picks =>
  packableItems(items).reduce<Picks>((fitted, item) => {
    return Object.entries(picks[item.id] || {}).reduce<Picks>(
      (acc, [batchId, quantity]) =>
        setPick(items, batches, acc, item.id, batchId, quantity).picks,
      fitted
    );
  }, {});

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
      detail: `This label does not say which batch it is. Choose the batch of ${name} by hand.`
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
