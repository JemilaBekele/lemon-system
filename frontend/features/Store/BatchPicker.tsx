'use client';

import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { ISellItem } from '@/models/Sell';
import {
  batchStock,
  fillPick,
  formatExpiry,
  lineLabel,
  pickedCount,
  setPick,
  type PackBatches,
  type Picks
} from '@/lib/packScan';

// Batches nothing is taken from that are listed before "Show more"
const MAX_UNPICKED = 3;

interface Props {
  item: ISellItem;
  items: ISellItem[];
  batches: PackBatches;
  picks: Picks;
  onPicksChange: (picks: Picks) => void;
  disabled?: boolean;
}

/**
 * The batches a line can be delivered from, with the shop's stock of each.
 * Ticking a batch takes what is still missing; the quantity can be changed.
 */
export default function BatchPicker({
  item,
  items,
  batches,
  picks,
  onPicksChange,
  disabled
}: Props) {
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState<{ batchId: string; text: string } | null>(
    null
  );

  const rows = batchStock(item, items, batches, picks);
  const picked = pickedCount(picks, item.id);
  // Units this line can still get, next to what it already has
  const possible = rows.reduce(
    (sum, b) => sum + b.picked + Math.max(0, b.left),
    0
  );
  const hidden = showAll
    ? []
    : rows.filter((b) => b.picked === 0).slice(MAX_UNPICKED);
  const shown = rows.filter((b) => !hidden.includes(b));

  const apply = (batchId: string, change: ReturnType<typeof setPick>) => {
    onPicksChange(change.picks);
    const batch = rows.find((b) => b.batchId === batchId);
    let text = '';
    if (change.limit === 'ordered') {
      text =
        change.quantity === 0
          ? `All ${item.quantity} are already chosen. Lower another batch first.`
          : `The order needs only ${item.quantity}.`;
    } else if (change.limit === 'stock') {
      text = `The shop has only ${batch?.available ?? 0} of this batch.`;
    }
    setNote(text ? { batchId, text } : null);
  };

  const toggle = (batchId: string, current: number) => {
    if (current > 0) {
      apply(batchId, setPick(items, batches, picks, item.id, batchId, 0));
      return;
    }
    const filled = fillPick(items, batches, picks, item.id, batchId);
    // Filling takes what fits, so only an empty result needs a reason
    const reason = picked >= item.quantity ? 'ordered' : 'stock';
    apply(batchId, { ...filled, limit: filled.quantity > 0 ? null : reason });
  };

  return (
    <div className='mt-2 space-y-1.5'>
      {possible < item.quantity && (
        <p className='text-sm font-semibold text-red-600'>
          {possible === 0
            ? 'No stock of this item in the shop'
            : `The order needs ${item.quantity}, the shop has ${possible}`}
        </p>
      )}
      {shown.map((batch) => {
        const on = batch.picked > 0;
        const boxId = `pick-${item.id}-${batch.batchId}`;
        return (
          <div key={batch.batchId}>
            <div
              className={`flex items-center gap-3 rounded-md border px-3 py-2 ${
                on
                  ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/40'
                  : 'bg-muted/30'
              }`}
            >
              <Checkbox
                id={boxId}
                checked={on}
                disabled={disabled}
                onCheckedChange={() => toggle(batch.batchId, batch.picked)}
              />
              <label
                htmlFor={boxId}
                className='flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline gap-x-4 gap-y-0.5 text-sm'
              >
                <span className='font-semibold'>Batch {batch.batchNumber}</span>
                <span className='text-muted-foreground text-xs'>
                  {formatExpiry(batch.expiryDate)}
                </span>
                <span
                  className={`font-semibold ${batch.left < 0 ? 'text-red-600' : ''}`}
                >
                  In shop: {batch.available}
                </span>
              </label>
              <Input
                value={on ? String(batch.picked) : ''}
                onChange={(e) =>
                  apply(
                    batch.batchId,
                    setPick(
                      items,
                      batches,
                      picks,
                      item.id,
                      batch.batchId,
                      Number(e.target.value.replace(/\D/g, ''))
                    )
                  )
                }
                onFocus={(e) => e.target.select()}
                disabled={disabled}
                inputMode='numeric'
                placeholder='0'
                aria-label={`Quantity of ${lineLabel(item)} from batch ${batch.batchNumber}`}
                className='bg-background h-9 w-20 text-center font-bold'
              />
            </div>
            {note?.batchId === batch.batchId && (
              <p className='mt-0.5 text-sm font-semibold text-red-600'>
                {note.text}
              </p>
            )}
          </div>
        );
      })}
      {hidden.length > 0 && (
        <button
          type='button'
          onClick={() => setShowAll(true)}
          className='text-sm font-semibold text-orange-600 hover:underline'
        >
          Show {hidden.length} more {hidden.length === 1 ? 'batch' : 'batches'}
        </button>
      )}
      {picked > 0 && picked < item.quantity && (
        <p className='text-sm font-semibold text-amber-700 dark:text-amber-400'>
          Partial: {picked} now, {item.quantity - picked} stays pending
        </p>
      )}
    </div>
  );
}
