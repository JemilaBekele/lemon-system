'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, MinusCircle, ScanBarcode, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ISellItem } from '@/models/Sell';
import {
  applyScan,
  formatExpiry,
  lineLabel,
  packableItems,
  refusedMessage,
  removeScan,
  scannedBatches,
  scannedCount,
  scanProgress,
  type PackBatches,
  type ScanCounts
} from '@/lib/packScan';
import { lookupBarcode } from '@/service/barcode';

type Feedback = {
  tone: 'ok' | 'warn' | 'bad';
  title: string;
  detail?: string;
} | null;

const TONES = {
  ok: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  bad: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
};

// Short error beep with the Web Audio API (no sound file needed)
const beep = (ok: boolean) => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'square';
    osc.frequency.value = ok ? 1200 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.08 : 0.45));
    osc.onended = () => ctx.close();
  } catch {
    // no sound available
  }
};

interface Props {
  items: ISellItem[];
  batches: PackBatches;
  /** Load the batches again (stock may have just arrived) */
  reloadBatches: () => Promise<PackBatches>;
  counts: ScanCounts;
  onCountsChange: (counts: ScanCounts) => void;
}

/**
 * Packing a sale: scan the batch label of every unit with a USB / Bluetooth
 * scanner (it types the code and presses Enter). Wrong items are refused.
 */
export default function ScanPackPanel({
  items,
  batches,
  reloadBatches,
  counts,
  onCountsChange
}: Props) {
  const [typed, setTyped] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Latest counts for a scan that arrives before the next render
  const countsRef = useRef(counts);
  useEffect(() => {
    countsRef.current = counts;
  }, [counts]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const lines = packableItems(items);
  const progress = scanProgress(items, counts);

  const handleCode = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    let { counts: next, result } = applyScan(
      items,
      batches,
      countsRef.current,
      code
    );
    if (result.kind === 'not-in-order' || result.kind === 'no-stock') {
      // Stock may have reached the shop after this page was opened
      setFeedback({ tone: 'warn', title: 'Checking the barcode…' });
      try {
        const fresh = await reloadBatches();
        ({ counts: next, result } = applyScan(
          items,
          fresh,
          countsRef.current,
          code
        ));
      } catch {
        // offline: keep the first answer
      }
    }
    if (result.kind === 'ok') {
      countsRef.current = next;
      onCountsChange(next);
      beep(true);
      const progress = `Batch ${result.batchNumber} · ${result.scanned} of ${result.needed} scanned`;
      setFeedback(
        result.sooner
          ? {
              tone: 'warn',
              title: `✓ ${result.label}`,
              detail: `${progress}. Batch ${result.sooner.batchNumber} expires sooner (${formatExpiry(result.sooner.expiryDate)}): use it first if you can.`
            }
          : { tone: 'ok', title: `✓ ${result.label}`, detail: progress }
      );
      return;
    }
    beep(false);
    if (result.kind === 'too-many') {
      setFeedback({
        tone: 'bad',
        title: 'Too many',
        detail: `All ${result.needed} of ${result.label} are already scanned. Do not pack this one.`
      });
      return;
    }
    if (result.kind === 'no-stock') {
      setFeedback({
        tone: 'bad',
        title: 'NOT ENOUGH STOCK',
        detail: `The system has only ${result.available} of batch ${result.batchNumber} of ${result.label} in this shop. Use another batch.`
      });
      return;
    }
    try {
      const refused = refusedMessage(items, await lookupBarcode(code), code);
      setFeedback({ tone: 'bad', ...refused });
    } catch {
      setFeedback({
        tone: 'bad',
        title: 'WRONG ITEM',
        detail: `Barcode ${code} is not in this order. Take it out.`
      });
    }
  };

  const removeOne = (itemId: string, batchId: string) => {
    const next = removeScan(countsRef.current, itemId, batchId);
    countsRef.current = next;
    onCountsChange(next);
  };

  return (
    <Card
      className={
        progress.complete
          ? 'border-green-300 dark:border-green-800'
          : 'border-orange-300 dark:border-orange-800'
      }
    >
      <CardHeader className='pb-3'>
        <CardTitle className='flex items-center gap-2 text-lg'>
          <ScanBarcode className='h-5 w-5 text-orange-500' />
          Scan to pack
          <span
            className={`ml-auto rounded-full px-3 py-1 text-sm font-bold ${
              progress.complete
                ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
                : 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300'
            }`}
          >
            {progress.scanned} / {progress.needed} scanned
          </span>
        </CardTitle>
        <p className='text-muted-foreground text-sm'>
          Scan the batch label of every item you put in the box. The batch is
          filled in by the scan; wrong items are refused.
        </p>
      </CardHeader>
      <CardContent className='space-y-3'>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const code = typed;
            setTyped('');
            handleCode(code);
          }}
        >
          <input
            ref={inputRef}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder='Click here, then scan a barcode'
            autoComplete='off'
            className='border-input bg-background focus-visible:ring-ring w-full rounded-md border px-3 py-2.5 font-mono text-base outline-none focus-visible:ring-2'
          />
        </form>

        {feedback && (
          <div
            className={`rounded-lg p-3 ${TONES[feedback.tone]}`}
          >
            <p className='text-lg font-extrabold'>{feedback.title}</p>
            {feedback.detail && <p className='text-sm font-semibold'>{feedback.detail}</p>}
          </div>
        )}

        <div className='space-y-2'>
          {lines.map((item) => {
            const scanned = scannedCount(counts, item.id);
            const done = scanned >= item.quantity;
            const available = batches[item.id] || [];
            const picked = scannedBatches(item.id, batches, counts);
            return (
              <div
                key={item.id}
                className={`flex items-center gap-3 rounded-lg border p-3 ${
                  done ? 'border-green-300 dark:border-green-800' : ''
                }`}
              >
                {done ? (
                  <CheckCircle2 className='h-5 w-5 shrink-0 text-green-600' />
                ) : available.length > 0 ? (
                  <Circle className='text-muted-foreground h-5 w-5 shrink-0' />
                ) : (
                  <XCircle className='h-5 w-5 shrink-0 text-red-600' />
                )}
                <div className='min-w-0 flex-1'>
                  <p className='truncate font-semibold'>{lineLabel(item)}</p>
                  {picked.length > 0 ? (
                    <div className='mt-1 flex flex-wrap gap-1.5'>
                      {picked.map((batch) => (
                        <span
                          key={batch.batchId}
                          className='bg-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium'
                        >
                          Batch {batch.batchNumber} × {batch.quantity}
                          <button
                            type='button'
                            onClick={() => removeOne(item.id, batch.batchId)}
                            title='Remove one scan'
                            aria-label={`Remove one scan of batch ${batch.batchNumber}`}
                            className='text-muted-foreground hover:text-foreground'
                          >
                            <MinusCircle className='h-4 w-4' />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : available.length > 0 ? (
                    <p className='text-muted-foreground text-xs'>
                      Take first: batch {available[0].batchNumber} (
                      {formatExpiry(available[0].expiryDate)})
                    </p>
                  ) : (
                    <p className='text-xs text-red-600'>
                      No stock of this item in the shop
                    </p>
                  )}
                </div>
                <span
                  className={`text-base font-extrabold tabular-nums ${done ? 'text-green-600' : ''}`}
                >
                  {scanned}/{item.quantity}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
