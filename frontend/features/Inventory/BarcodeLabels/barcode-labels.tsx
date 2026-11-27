'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { toast } from 'sonner';
import { Pencil, Printer, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  getBarcodeLabelItems,
  setItemBarcode,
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

const keyOf = (item: BarcodeLabelItem) => `${item.kind}:${item.id}`;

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

export default function BarcodeLabelsPage() {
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
  const [editing, setEditing] = useState<BarcodeLabelItem | null>(null);
  const [newCode, setNewCode] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getBarcodeLabelItems({ search: query, page, limit: PAGE_SIZE });
      setItems(res.items);
      setTotal(res.total);
    } catch {
      toast.error('Could not load products');
    } finally {
      setLoading(false);
    }
  }, [query, page]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (item: BarcodeLabelItem, on: boolean) => {
    const key = keyOf(item);
    setChosen((prev) => {
      const next = { ...prev };
      if (on) next[key] = item;
      else delete next[key];
      return next;
    });
    if (on && !copies[key]) setCopies((prev) => ({ ...prev, [key]: 1 }));
  };

  const selected = useMemo(() => Object.values(chosen), [chosen]);
  const labelCount = selected.reduce((n, item) => n + (copies[keyOf(item)] || 1), 0);
  const allOnPage = items.length > 0 && items.every((i) => chosen[keyOf(i)]);

  const print = () => {
    const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0];
    const printable = selected.filter((item) => item.barcode);
    if (printable.length === 0) {
      toast.error('Choose at least one item');
      return;
    }
    const barHeight = size.h >= 40 ? 60 : size.h >= 30 ? 42 : 34;
    const labels = printable
      .flatMap((item) => {
        const svg = barcodeSvg(item.barcode as string, { height: barHeight, fontSize: 14 });
        const html = `<div class="label">
            <div class="name">${escapeHtml(item.name)}</div>
            ${item.variantName ? `<div class="variant">${escapeHtml(item.variantName)}</div>` : ''}
            <div class="code">${svg}</div>
          </div>`;
        return Array(Math.max(1, copies[keyOf(item)] || 1)).fill(html);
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

  const saveBarcode = async (code: string | null) => {
    if (!editing) return;
    setSaving(true);
    try {
      const updated = await setItemBarcode(editing.kind, editing.id, code);
      toast.success(code ? 'Factory barcode saved' : 'New barcode generated');
      const apply = (i: BarcodeLabelItem) =>
        keyOf(i) === keyOf(editing) ? { ...i, barcode: updated.barcode } : i;
      setItems((prev) => prev.map(apply));
      setChosen((prev) =>
        prev[keyOf(editing)] ? { ...prev, [keyOf(editing)]: apply(prev[keyOf(editing)]) } : prev
      );
      setEditing(null);
    } catch (error) {
      const message = (error as { response?: { data?: { message?: string } } })?.response
        ?.data?.message;
      toast.error(message || 'Could not save the barcode');
    } finally {
      setSaving(false);
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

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
              placeholder='Search by name, code or barcode (or scan one)'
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
        Every product and variant has a barcode. Tick the items, set how many labels each
        needs (one per box), and print on the label printer. If a box already has a factory
        barcode, use <strong>Edit</strong> and scan it, so you don&apos;t need a label.
      </p>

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
              <th className='p-3'>Code</th>
              <th className='p-3'>Barcode</th>
              <th className='w-28 p-3'>Labels</th>
              <th className='w-20 p-3' />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className='text-muted-foreground p-6 text-center'>
                  Loading…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className='text-muted-foreground p-6 text-center'>
                  No products found.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const key = keyOf(item);
                const on = !!chosen[key];
                return (
                  <tr key={key} className='border-t'>
                    <td className='p-3'>
                      <Checkbox checked={on} onCheckedChange={(v) => toggle(item, !!v)} />
                    </td>
                    <td className='p-3'>
                      <p className='font-semibold'>{item.name}</p>
                      {item.variantName && (
                        <p className='text-muted-foreground text-xs'>{item.variantName}</p>
                      )}
                    </td>
                    <td className='text-muted-foreground p-3 font-mono text-xs'>{item.code}</td>
                    <td className='p-3'>
                      {item.barcode ? (
                        <BarcodePreview code={item.barcode} />
                      ) : (
                        <span className='text-red-600'>None</span>
                      )}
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
                    <td className='p-3'>
                      <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => {
                          setEditing(item);
                          setNewCode('');
                        }}
                      >
                        <Pencil className='mr-1 h-3.5 w-3.5' /> Edit
                      </Button>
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
            Page {page} of {pages} · {total} products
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

      {/* Edit barcode */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Barcode: {editing?.name}
              {editing?.variantName ? ` (${editing.variantName})` : ''}
            </DialogTitle>
            <DialogDescription>
              Current barcode <span className='font-mono'>{editing?.barcode || 'none'}</span>.
              Scan the factory barcode on the box to use it instead, or generate a new one.
              Labels printed with the old barcode stop working.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newCode.trim()) saveBarcode(newCode.trim());
            }}
          >
            <Input
              autoFocus
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder='Scan or type the factory barcode'
              className='font-mono'
            />
          </form>
          <DialogFooter className='gap-2 sm:justify-between'>
            <Button variant='outline' disabled={saving} onClick={() => saveBarcode(null)}>
              <RefreshCw className='mr-2 h-4 w-4' /> Generate new
            </Button>
            <Button disabled={saving || !newCode.trim()} onClick={() => saveBarcode(newCode.trim())}>
              Save factory barcode
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
