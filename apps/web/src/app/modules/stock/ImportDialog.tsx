import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, Field, toast } from '../../../ui';
import { saveBlob } from '../sell/shared';
import { useDefaultWarehouse, WarehouseSelect } from './common';

interface Report { rows: number; ready: number; styles: number; created: number; newCategories: string[]; withStock: number; problems: { line: number; name: string; problem: string }[] }
const HEADINGS = ['Name', 'SKU', 'Barcode', 'Category', 'Brand', 'Unit', 'HSN', 'GST', 'Price', 'MRP', 'Cost', 'Reorder level', 'Opening stock', 'Track by', 'PLU', 'Warranty months'];
const MAX_BYTES = 800_000;

/** Spreadsheets on Windows often save in the older encoding. */
export async function textOf(file: File) {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** Check first, then add. The server reads the file both times, so what was checked is what is saved. */
export function ImportDialog({ items, sized, footwear, onClose }: { items: string; /** The trade sells by size: colour and size are columns. */ sized?: boolean; footwear?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const usual = useDefaultWarehouse();
  // Only a business with a GSTIN may ever have claimed the GST in its costs.
  const registered = useTenant((s) => s.session?.branches.some((b) => (b.gstCredit ?? b.chargesGst) !== false) ?? false);
  const [costsWithGst, setCostsWithGst] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const warehouseId = chosen ?? ((can('inventory.adjustment.create') && usual?.id) || '');
  const send = useMutation({
    mutationFn: (x: { csv: string; warehouseId: string; commit: boolean; costsWithGst: boolean }) => tenantApi.post<Report>('/products/import', { csv: x.csv, warehouseId: x.warehouseId || undefined, commit: x.commit, ...(x.costsWithGst ? { costsWithGst: true } : {}) }),
    onSuccess: (r, x) => {
      if (!x.commit) return;
      toast.success(`${r.created.toLocaleString('en-IN')} ${r.styles ? 'items' : items} added`);
      ['products', 'categories', 'stock', 'setup-guide', 'stock-movements'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: toast.error,
  });
  const { mutate } = send;
  // Checked again whenever the file or the location changes, also when the locations load after the file was chosen.
  useEffect(() => { if (file) mutate({ csv: file.csv, warehouseId, costsWithGst, commit: false }); }, [file, warehouseId, costsWithGst, mutate]);
  const pick = async (f?: File) => {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) return toast.error('Save the sheet as CSV first (File, Save as, CSV)');
    if (f.size > MAX_BYTES) return toast.error('This file is too large. Split it into smaller files.');
    setFile({ name: f.name, csv: await textOf(f) });
  };
  const r = send.data;
  const headings = [HEADINGS[0], ...(sized ? ['Colour', 'Size'] : []), ...(footwear ? ['Article number'] : []), ...HEADINGS.slice(1)];
  return (
    <Dialog open onClose={onClose} title={`Bring in your ${items}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!file || !r?.ready || send.isPending} loading={send.isPending && send.variables?.commit} onClick={() => send.mutate({ csv: file!.csv, warehouseId, costsWithGst, commit: true })}>Add {r?.ready ? r.ready.toLocaleString('en-IN') : ''} {r?.styles ? 'items' : items}</Button></>}>
      <p className="text-[13px]">Use a list from your old billing program or a spreadsheet, saved as CSV. Only the name is needed. Nothing is saved until you press Add, and {items} you already have are never changed.</p>
      {sized && <p className="mt-2 text-[13px]">Give each size its own row, with the same name and its own colour and size. Rows with the same name become one style. New sizes of a style you already have are added to it.{footwear && ' If a style comes in several widths, add a column called Width.'}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept=".csv,text/csv,text/plain" className="sr-only" aria-label="Choose the CSV file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <Button icon={<FileSpreadsheet className="size-4" />} onClick={() => input.current?.click()}>{file ? 'Choose another file' : 'Choose a file'}</Button>
        <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => saveBlob(new Blob([`\ufeff${headings.join(',')}\r\n`], { type: 'text/csv' }), 'godevsflow-items.csv')}>Empty sheet with headings</Button>
        {file && <span className="truncate text-[13px] text-ink-3">{file.name}</span>}
      </div>
      {can('inventory.adjustment.create') && (
        <div className="mt-3 max-w-xs"><Field label="Where the opening stock is" optional hint="Only if your file has a stock column">{(f) => <WarehouseSelect id={f.id} value={warehouseId} onChange={setChosen} />}</Field></div>
      )}
      {registered && <Checkbox className="mt-3 text-[13px]" label="The costs in this file contain GST that I claimed" description="The GST is then taken out of the cost and the stock value. Leave it empty if the costs are without GST, or if you could not claim it." checked={costsWithGst} onChange={(e) => setCostsWithGst(e.target.checked)} />}
      {send.isPending && !send.variables?.commit && <p role="status" className="mt-4 text-[13px] text-ink-3">Checking the file…</p>}
      {r && file && !send.isPending && (
        <div className="mt-4 space-y-3" aria-live="polite">
          <div className="flex flex-wrap gap-2">
            <Badge tone="positive">{r.ready.toLocaleString('en-IN')} ready</Badge>
            {!!r.styles && <Badge tone="accent">sizes of {r.styles.toLocaleString('en-IN')} {r.styles === 1 ? 'style' : 'styles'}</Badge>}
            {!!r.withStock && <Badge tone="info">{r.withStock.toLocaleString('en-IN')} with opening stock</Badge>}
            {!!r.newCategories.length && <Badge tone="accent">{r.newCategories.length} new groups</Badge>}
            {!!r.problems.length && <Badge tone="warning">{r.problems.length.toLocaleString('en-IN')} left out</Badge>}
          </div>
          {!!r.problems.length && (
            <div className="max-h-56 overflow-y-auto rounded-control border border-line">
              <table className="w-full text-[13px]">
                <thead><tr className="bg-sunken/70 text-left text-2xs text-ink-3 uppercase"><th className="px-3 py-2">Row</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Why it is left out</th></tr></thead>
                <tbody>{r.problems.slice(0, 200).map((p) => <tr key={p.line} className="border-t border-line align-top"><td className="px-3 py-1.5 tabular">{p.line}</td><td className="px-3 py-1.5">{p.name || '—'}</td><td className="px-3 py-1.5">{p.problem}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {r.problems.length > 200 && <p className="text-[12.5px] text-ink-3">Showing the first 200.</p>}
        </div>
      )}
    </Dialog>
  );
}
