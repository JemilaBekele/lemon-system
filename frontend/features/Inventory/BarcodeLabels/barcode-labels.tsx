'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { toast } from 'sonner';
import { Printer, Search } from 'lucide-react';
import Link from 'next/link';
import { formatExpiry } from '@/lib/packScan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  getBarcodeLabelItems,
  type BarcodeLabelItem
} from '@/service/barcode';

// Common thermal label sizes (width x height, mm)
const LABEL_SIZES = [
  { id: '50x30', w: 50, h: 30 },
  { id: '40x30', w: 40, h: 30 },
  { id: '50x25', w: 50, h: 25 },
  { id: '58x40', w: 58, h: 40 }
] as const;

const PAGE_SIZE = 50;
// A purchase is listed whole, so all its labels print in one go
const PURCHASE_PAGE_SIZE = 200;

const clampCopies = (n: number) => Math.max(1, Math.min(500, n || 1));

const isEan13 = (code: string) => /^\d{13}$/.test(code);

/** Barcode as SVG markup (EAN-13 when it is one, else Code 128). */
const barcodeSvg = (code: string, opts: { height: number; fontSize: number }) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, code, {
      format: isEan13(code) ? 'EAN13' : 'CODE128',
      height: opts.height,
      width: 2,
      fontSize: opts.fontSize,
      margin: 0,
      displayValue: true,
      background: '#ffffff'
    });
  } catch {
    // invalid for the format: fall back to Code 128
    JsBarcode(svg, code, {
      format: 'CODE128',
      height: opts.height,
      width: 2,
      fontSize: opts.fontSize,
      margin: 0
    });
  }
  return svg.outerHTML;
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
  );

function BarcodePreview({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = barcodeSvg(code, { height: 34, fontSize: 13 });
  }, [code]);
  return <div ref={ref} className='[&_svg]:h-12 [&_svg]:w-auto' />;
}

export default function BarcodeLabelsPage({
  purchaseId
}: {
  /** Only the batches of this purchase, one label per unit received */
  purchaseId?: string;
}) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<BarcodeLabelItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  // Labels to print per item (key -> copies); kept across searches
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [chosen, setChosen] = useState<Record<string, BarcodeLabelItem>>({});
  const [sizeId, setSizeId] = useState<string>('50x30');
  const [invoiceNo, setInvoiceNo] = useState<string | null>(null);

  // Batches of the purchase already ticked once: a reload must not re-tick them
  const prefilled = useRef(new Set<string>());
  const pageSize = purchaseId ? PURCHASE_PAGE_SIZE : PAGE_SIZE;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getBarcodeLabelItems({ search: query, purchaseId, page, limit: pageSize });
      setItems(res.items);
      setTotal(res.total);
      setInvoiceNo(res.invoiceNo);
      // A purchase opens ready to print: every batch, one label per unit
      if (purchaseId && !query) {
        const fresh = res.items.filter((i) => !prefilled.current.has(i.id));
        fresh.forEach((i) => prefilled.current.add(i.id));
        const units = Object.fromEntries(
          fresh.map((i) => [i.id, clampCopies(i.quantity)])
        );
        setChosen((prev) => ({
          ...prev,
          ...Object.fromEntries(fresh.map((i) => [i.id, i]))
        }));
        setCopies((prev) => ({ ...units, ...prev }));
      }
    } catch {
      toast.error('Could not load the batches');
    } finally {
      setLoading(false);
    }
  }, [query, page, purchaseId, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (item: BarcodeLabelItem, on: boolean) => {
    const key = item.id;
    setChosen((prev) => {
      const next = { ...prev };
      if (on) next[key] = item;
      else delete next[key];
      return next;
    });
    if (on && !copies[key])
      setCopies((prev) => ({ ...prev, [key]: clampCopies(item.quantity) }));
  };

  const selected = useMemo(() => Object.values(chosen), [chosen]);
  const labelCount = selected.reduce((n, item) => n + (copies[item.id] || 1), 0);
  const allOnPage = items.length > 0 && items.every((i) => chosen[i.id]);

  const print = () => {
    const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0];
    const printable = selected;
    if (printable.length === 0) {
      toast.error('Choose at least one item');
      return;
    }
    const barHeight = size.h >= 40 ? 60 : size.h >= 30 ? 42 : 34;
    const labels = printable
      .flatMap((item) => {
        const svg = barcodeSvg(item.barcode, { height: barHeight, fontSize: 14 });
        const html = `<div class="label">
            <div class="name">${escapeHtml(item.name)}</div>
            ${item.variantName ? `<div class="variant">${escapeHtml(item.variantName)}</div>` : ''}
            <div class="batch">Batch ${escapeHtml(item.batchNumber)} · ${item.expiryDate ? `Exp ${formatExpiry(item.expiryDate)}` : 'No expiry'}</div>
            <div class="code">${svg}</div>
          </div>`;
        return Array(Math.max(1, copies[item.id] || 1)).fill(html);
      })
      .join('');

    const doc = `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title>
      <style>
        @page { size: ${size.w}mm ${size.h}mm; margin: 0; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
        .label { width: ${size.w}mm; height: ${size.h}mm; padding: 1.5mm 2mm; overflow: hidden;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          page-break-after: always; break-after: page; }
        .name { font-size: 8pt; font-weight: 700; line-height: 1.15; text-align: center;
          max-height: 2.3em; overflow: hidden; width: 100%; }
        .variant { font-size: 8pt; font-weight: 700; text-align: center; margin-top: 0.3mm; }
        .batch { font-size: 7pt; text-align: center; margin-top: 0.3mm; width: 100%;
          white-space: nowrap; overflow: hidden; }
        .code { margin-top: 0.8mm; width: 100%; display: flex; justify-content: center; flex: 1; min-height: 0; }
        .code svg { max-width: 100%; height: 100%; }
      </style></head><body>${labels}</body></html>`;

    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    if (!win) {
      frame.remove();
      return;
    }
    win.document.open();
    win.document.write(doc);
    win.document.close();
    setTimeout(() => {
      win.focus();
      win.print();
      setTimeout(() => frame.remove(), 1000);
    }, 250);
  };

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className='space-y-4'>
      {/* Toolbar */}
      <div className='flex flex-col gap-3 lg:flex-row lg:items-center'>
        <form
          className='flex flex-1 gap-2'
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(search.trim());
          }}
        >
          <div className='relative flex-1'>
            <Search className='text-muted-foreground absolute top-2.5 left-2.5 h-4 w-4' />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder='Search by name, code, batch number or barcode (or scan one)'
              className='pl-8'
            />
          </div>
          <Button type='submit' variant='outline'>
            Search
          </Button>
        </form>
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-muted-foreground text-sm'>Label size</span>
          <select
            value={sizeId}
            onChange={(e) => setSizeId(e.target.value)}
            className='border-input bg-background h-9 rounded-md border px-2 text-sm'
          >
            {LABEL_SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.w} × {s.h} mm
              </option>
            ))}
          </select>
          <Button onClick={print} disabled={labelCount === 0}>
            <Printer className='mr-2 h-4 w-4' />
            Print {labelCount > 0 ? `${labelCount} label${labelCount === 1 ? '' : 's'}` : 'labels'}
          </Button>
        </div>
      </div>

      <p className='text-muted-foreground text-sm'>
        Every batch has its own barcode, and packing only accepts batch labels. Tick
        the batches, set how many labels each needs (one per box), and print on the label
        printer. The number starts at {purchaseId ? 'what was received' : 'what is in stock now'}.
      </p>

      {purchaseId && (
        <p className='text-sm font-medium'>
          Purchase {invoiceNo ?? ''} ·{' '}
          <Link href='/dashboard/BarcodeLabels' className='text-primary underline'>
            Show all batches in stock
          </Link>
        </p>
      )}

      {/* Items */}
      <div className='overflow-x-auto rounded-lg border'>
        <table className='w-full text-sm'>
          <thead className='bg-muted/50'>
            <tr className='text-left'>
              <th className='w-10 p-3'>
                <Checkbox
                  checked={allOnPage}
                  onCheckedChange={(v) => items.forEach((i) => toggle(i, !!v))}
                />
              </th>
              <th className='p-3'>Product</th>
              <th className='p-3'>Batch</th>
              <th className='p-3'>Expiry</th>
              <th className='p-3'>{purchaseId ? 'Received' : 'In stock'}</th>
              <th className='p-3'>Barcode</th>
              <th className='w-28 p-3'>Labels</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className='text-muted-foreground p-6 text-center'>
                  Loading…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className='text-muted-foreground p-6 text-center'>
                  No batches found.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const key = item.id;
                const on = !!chosen[key];
                return (
                  <tr key={key} className='border-t'>
                    <td className='p-3'>
                      <Checkbox checked={on} onCheckedChange={(v) => toggle(item, !!v)} />
                    </td>
                    <td className='p-3'>
                      <p className='font-semibold'>{item.name}</p>
                      <p className='text-muted-foreground text-xs'>
                        {[item.variantName, item.code].filter(Boolean).join(' · ')}
                      </p>
                    </td>
                    <td className='p-3'>{item.batchNumber}</td>
                    <td className='p-3 whitespace-nowrap'>{formatExpiry(item.expiryDate)}</td>
                    <td className='p-3'>{item.quantity}</td>
                    <td className='p-3'>
                      <BarcodePreview code={item.barcode} />
                    </td>
                    <td className='p-3'>
                      <Input
                        type='number'
                        min={1}
                        max={500}
                        value={on ? copies[key] || 1 : ''}
                        placeholder='—'
                        onChange={(e) => {
                          const n = Math.max(0, Math.min(500, Number(e.target.value) || 0));
                          setCopies((prev) => ({ ...prev, [key]: n || 1 }));
                          toggle(item, n > 0);
                        }}
                        className='h-8 w-20'
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className='flex items-center justify-between text-sm'>
          <span className='text-muted-foreground'>
            Page {page} of {pages} · {total} batches
          </span>
          <div className='flex gap-2'>
            <Button
              variant='outline'
              size='sm'
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              variant='outline'
              size='sm'
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
