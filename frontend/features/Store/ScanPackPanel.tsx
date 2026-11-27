'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, MinusCircle, ScanBarcode, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ISellItem } from '@/models/Sell';
import {
  applyScan,
  expectedBarcode,
  lineLabel,
  packableItems,
  scanProgress,
  type ScanCounts
} from '@/lib/packScan';
import { lookupBarcode } from '@/service/barcode';

type Feedback = { tone: 'ok' | 'bad'; title: string; detail?: string } | null;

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
  counts: ScanCounts;
  onCountsChange: (counts: ScanCounts) => void;
}

/**
 * Online order packing: scan every unit with a USB / Bluetooth scanner (it
 * types the code and presses Enter). Wrong items are refused.
 */
export default function ScanPackPanel({ items, counts, onCountsChange }: Props) {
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
    const { counts: next, result } = applyScan(items, countsRef.current, code);
    if (result.kind === 'ok') {
      countsRef.current = next;
      onCountsChange(next);
      beep(true);
      setFeedback({
        tone: 'ok',
        title: `✓ ${result.label}`,
        detail: `${result.scanned} of ${result.needed} scanned`
      });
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
    setFeedback({ tone: 'bad', title: 'WRONG ITEM', detail: 'Checking the barcode…' });
    try {
      const found = await lookupBarcode(code);
      const name = found
        ? found.subProduct
          ? `${found.product.name} (${found.subProduct.name})`
          : found.product.name
        : null;
      setFeedback({
        tone: 'bad',
        title: 'WRONG ITEM',
        detail: name
          ? `This is ${name}. It is not in this order. Take it out.`
          : `Unknown barcode ${code}. Take it out.`
      });
    } catch {
      setFeedback({
        tone: 'bad',
        title: 'WRONG ITEM',
        detail: `Barcode ${code} is not in this order. Take it out.`
      });
    }
  };

  const removeOne = (itemId: string) => {
    const current = countsRef.current[itemId] || 0;
    if (current <= 0) return;
    const next = { ...countsRef.current, [itemId]: current - 1 };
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
          Online order: scan to pack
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
          Scan every item you put in the box. Delivery is only possible when
          every item is scanned; wrong items are refused.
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
            className={`rounded-lg p-3 ${
              feedback.tone === 'ok'
                ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
                : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
            }`}
          >
            <p className='text-lg font-extrabold'>{feedback.title}</p>
            {feedback.detail && <p className='text-sm font-semibold'>{feedback.detail}</p>}
          </div>
        )}

        <div className='space-y-2'>
          {lines.map((item) => {
            const scanned = counts[item.id] || 0;
            const done = scanned >= item.quantity;
            const code = expectedBarcode(item);
            return (
              <div
                key={item.id}
                className={`flex items-center gap-3 rounded-lg border p-3 ${
                  done ? 'border-green-300 dark:border-green-800' : ''
                }`}
              >
                {done ? (
                  <CheckCircle2 className='h-5 w-5 shrink-0 text-green-600' />
                ) : code ? (
                  <Circle className='text-muted-foreground h-5 w-5 shrink-0' />
                ) : (
                  <XCircle className='h-5 w-5 shrink-0 text-red-600' />
                )}
                <div className='min-w-0 flex-1'>
                  <p className='truncate font-semibold'>{lineLabel(item)}</p>
                  <p
                    className={`font-mono text-xs ${code ? 'text-muted-foreground' : 'text-red-600'}`}
                  >
                    {code ? `Barcode ${code}` : 'No barcode: print its label first'}
                  </p>
                </div>
                <span
                  className={`text-base font-extrabold tabular-nums ${done ? 'text-green-600' : ''}`}
                >
                  {scanned}/{item.quantity}
                </span>
                {scanned > 0 && (
                  <button
                    type='button'
                    onClick={() => removeOne(item.id)}
                    title='Remove one scan'
                    className='text-muted-foreground hover:text-foreground'
                  >
                    <MinusCircle className='h-5 w-5' />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
