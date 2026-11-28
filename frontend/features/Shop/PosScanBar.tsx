'use client';

import { useEffect, useRef, useState } from 'react';
import { ScanBarcode, ShoppingCart, Search } from 'lucide-react';

export type ScanMode = 'add' | 'lookup';
export type ScanFeedback = { tone: 'ok' | 'bad' | 'info'; text: string } | null;

// Short beep with the Web Audio API (no sound file needed)
export const scanBeep = (ok: boolean) => {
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
  /** Handle one scanned code; returns what to show under the box. */
  onScan: (code: string, mode: ScanMode) => Promise<ScanFeedback>;
  /** False while a window is open over the page; focus returns after. */
  active?: boolean;
}

/**
 * POS scan box: a USB / Bluetooth scanner types the code and presses Enter.
 * "Add to cart" puts the item in the cart (scan again = one more);
 * "Look up" opens the item to see its stock and prices.
 */
export default function PosScanBar({ onScan, active = true }: Props) {
  const [mode, setMode] = useState<ScanMode>('add');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ready for the next scan, also after the shop / price window closes
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => inputRef.current?.focus(), 150);
    return () => clearTimeout(t);
  }, [active]);

  const submit = async () => {
    const code = typed.trim();
    setTyped('');
    if (!code || busy) return;
    setBusy(true);
    try {
      const result = await onScan(code, mode);
      setFeedback(result);
      if (result) scanBeep(result.tone !== 'bad');
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const modeButton = (value: ScanMode, label: string, Icon: typeof Search) => (
    <button
      type='button'
      onClick={() => {
        setMode(value);
        inputRef.current?.focus();
      }}
      className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
        mode === value
          ? 'bg-orange-500 text-white'
          : 'text-muted-foreground hover:bg-muted'
      }`}
    >
      <Icon className='h-4 w-4' />
      {label}
    </button>
  );

  return (
    <div className='w-full rounded-lg border-2 border-orange-300 p-4 shadow-md dark:border-orange-800'>
      <div className='mb-3 flex flex-wrap items-center gap-2'>
        <ScanBarcode className='h-5 w-5 text-orange-500' />
        <h2 className='text-lg font-bold'>Scan barcode</h2>
        <div className='bg-muted/50 ml-auto flex gap-1 rounded-lg p-1'>
          {modeButton('add', 'Add to cart', ShoppingCart)}
          {modeButton('lookup', 'Look up', Search)}
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          ref={inputRef}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={
            mode === 'add'
              ? 'Click here, then scan: the item goes into the cart'
              : 'Click here, then scan: the item opens'
          }
          autoComplete='off'
          disabled={busy}
          className='border-input bg-background focus-visible:ring-ring w-full rounded-md border px-3 py-2.5 font-mono text-base outline-none focus-visible:ring-2'
        />
      </form>
      {feedback && (
        <p
          className={`mt-2 rounded-md px-3 py-2 text-sm font-semibold ${
            feedback.tone === 'ok'
              ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
              : feedback.tone === 'bad'
                ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                : 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
