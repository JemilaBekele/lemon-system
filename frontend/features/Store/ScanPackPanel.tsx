'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, ScanBarcode, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ISellItem } from '@/models/Sell';
import {
  applyScan,
  formatExpiry,
  lineLabel,
  packableItems,
  pickProgress,
  pickedCount,
  refusedMessage,
  type PackBatches,
  type Picks
} from '@/lib/packScan';
import { lookupBarcode } from '@/service/barcode';
import BatchPicker from './BatchPicker';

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
  picks: Picks;
  onPicksChange: (picks: Picks) => void;
  disabled?: boolean;
}

/**
 * Choosing what to deliver: tick a batch of each item, or scan its label with
 * a USB / Bluetooth scanner (it types the code and presses Enter), then change
 * the quantity if needed. Scanning is optional; wrong items are refused.
 */
export default function ScanPackPanel({
  items,
  batches,
  reloadBatches,
  picks,
  onPicksChange,
  disabled
}: Props) {
  const [typed, setTyped] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Latest picks for a scan that arrives before the next render
  const picksRef = useRef(picks);
  useEffect(() => {
    picksRef.current = picks;
  }, [picks]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const lines = packableItems(items);
  const progress = pickProgress(items, picks);

  const handleCode = async (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    let { picks: next, result } = applyScan(
      items,
      batches,
      picksRef.current,
      code
    );
    if (result.kind === 'not-in-order' || result.kind === 'no-stock') {
      // Stock may have reached the shop after this page was opened
      setFeedback({ tone: 'warn', title: 'Checking the barcode…' });
      try {
        const fresh = await reloadBatches();
        ({ picks: next, result } = applyScan(
          items,
          fresh,
          picksRef.current,
          code
        ));
      } catch {
        // offline: keep the first answer
      }
    }
    if (result.kind === 'ok') {
      picksRef.current = next;
      onPicksChange(next);
      beep(true);
      const progress = `Batch ${result.batchNumber}: ${result.quantity} of ${result.needed}. Change the quantity below if needed`;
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
    if (result.kind === 'already') {
      beep(true);
      setFeedback({
        tone: 'ok',
        title: `✓ ${result.label}`,
        detail: `Batch ${result.batchNumber} is already chosen: ${result.quantity}. Change the quantity below if needed.`
      });
      return;
    }
    beep(false);
    if (result.kind === 'full') {
      setFeedback({
        tone: 'bad',
        title: 'Already full',
        detail: `All ${result.needed} of ${result.label} are chosen. To use batch ${result.batchNumber}, lower another batch first.`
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
          Choose batches to deliver
          <span
            className={`ml-auto rounded-full px-3 py-1 text-sm font-bold ${
              progress.complete
                ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
                : 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300'
            }`}
          >
            {progress.picked} / {progress.needed} chosen
          </span>
        </CardTitle>
        <p className='text-muted-foreground text-sm'>
          Tick a batch (or scan its label) and check the quantity. You can use
          several batches for one item, or deliver less now: the rest stays
          pending.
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
            placeholder='Optional: click here, then scan a batch label'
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
            const picked = pickedCount(picks, item.id);
            const done = picked >= item.quantity;
            const available = batches[item.id] || [];
            return (
              <div
                key={item.id}
                className={`flex items-start gap-3 rounded-lg border p-3 ${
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
                  <BatchPicker
                    item={item}
                    items={items}
                    batches={batches}
                    picks={picks}
                    onPicksChange={onPicksChange}
                    disabled={disabled}
                  />
                </div>
                <span
                  className={`text-base font-extrabold tabular-nums ${done ? 'text-green-600' : ''}`}
                >
                  {picked}/{item.quantity}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
