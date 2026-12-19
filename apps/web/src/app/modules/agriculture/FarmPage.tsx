import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Droplets, MapPinned, Sprout } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, QtyInput, Select, Skeleton, qty, toast } from '../../../ui';
import { acres, isoDay } from '../projects/shared';
import { CYCLE_STATUS, daysBetween, useFarm, type Cycle, type Plot } from './shared';

const NEXT: Record<Cycle['status'], { to: string; label: string }[]> = {
  planned: [{ to: 'growing', label: 'Mark sown' }, { to: 'failed', label: 'Abandon' }],
  growing: [{ to: 'harvesting', label: 'Start harvest' }, { to: 'failed', label: 'Crop failed' }],
  harvesting: [{ to: 'closed', label: 'Close cycle' }, { to: 'growing', label: 'Back to growing' }],
  closed: [], failed: [],
};

export function FarmPage() {
  const can = useCan();
  const farm = useFarm();
  const [plotOpen, setPlotOpen] = useState(false);
  const [cycleFor, setCycleFor] = useState<Plot | null | 'any'>(null);
  const [open, setOpen] = useState<Cycle | null>(null);
  const plots = farm.data?.plots ?? [];
  const cycles = useMemo(() => farm.data?.cycles ?? [], [farm.data]);
  const totalArea = plots.reduce((a, p) => a + p.areaMilliAcres, 0);
  const sown = cycles.filter((c) => ['planned', 'growing', 'harvesting'].includes(c.status)).reduce((a, c) => a + c.areaMilliAcres, 0);
  // Timeline window: from 30 days before the earliest open sowing to 30 days after the latest expected harvest, at least 12 months.
  const window = useMemo(() => {
    const open = cycles.filter((c) => !['closed', 'failed'].includes(c.status) || daysBetween(c.sowingDate, new Date()) < 400);
    const start = new Date(Math.min(Date.now() - 180 * 86_400_000, ...open.map((c) => +new Date(c.sowingDate))));
    const end = new Date(Math.max(Date.now() + 180 * 86_400_000, ...open.map((c) => +new Date(c.expectedHarvestDate ?? c.sowingDate) + 30 * 86_400_000)));
    start.setDate(1);
    return { start, end, days: daysBetween(start, end) };
  }, [cycles]);
  const months = useMemo(() => {
    const out: Date[] = [];
    const d = new Date(window.start);
    while (d < window.end) { out.push(new Date(d)); d.setMonth(d.getMonth() + 1); }
    return out;
  }, [window]);
  const x = (d: string | Date) => `${Math.max(0, Math.min(100, (daysBetween(window.start, d) / window.days) * 100))}%`;
  return (
    <>
      <PageHeader title="Plots & crops" description="Each plot with its crop cycles on a season timeline: sowing to expected harvest, with what has been harvested so far."
        meta={<><Badge tone="positive">{acres(sown)} under crop</Badge><Badge>{acres(totalArea)} in {plots.length} plot{plots.length === 1 ? '' : 's'}</Badge></>}
        actions={<>{can('agriculture.plot.manage') && <Button icon={<MapPinned className="size-4" />} onClick={() => setPlotOpen(true)}>Add plot</Button>}{can('agriculture.cycle.create') && !!plots.length && <Button variant="primary" icon={<Sprout className="size-4" />} onClick={() => setCycleFor('any')}>New crop cycle</Button>}</>} />
      {farm.isLoading ? <Skeleton className="h-96 rounded-panel" /> : farm.isError ? <Panel><ErrorState error={farm.error} onRetry={() => farm.refetch()} /></Panel>
        : !plots.length ? <Panel><EmptyState icon={<MapPinned className="size-6" />} title="No plots yet" body="Add each field or plot with its area, then start crop cycles on it." action={can('agriculture.plot.manage') && <Button variant="primary" onClick={() => setPlotOpen(true)}>Add plot</Button>} /></Panel>
        : (
          <Panel flush>
            <div className="overflow-x-auto">
              <div className="min-w-[900px]">
                <div className="grid grid-cols-[230px_1fr] border-b border-line text-2xs text-ink-3">
                  <div className="px-4 py-2 font-semibold">Plot</div>
                  <div className="relative h-8">
                    {months.map((m) => <span key={+m} className="absolute top-2 border-l border-line pl-1" style={{ left: x(m) }}>{m.toLocaleDateString('en-IN', { month: 'short' })}{m.getMonth() === 0 ? ` ${m.getFullYear()}` : ''}</span>)}
                    <span className="absolute top-0 bottom-0 w-px bg-brand" style={{ left: x(new Date()) }} aria-hidden />
                  </div>
                </div>
                {plots.map((p) => {
                  const mine = cycles.filter((c) => c.plotId === p._id);
                  const used = mine.filter((c) => ['planned', 'growing', 'harvesting'].includes(c.status)).reduce((a, c) => a + c.areaMilliAcres, 0);
                  return (
                    <div key={p._id} className="grid grid-cols-[230px_1fr] border-b border-line last:border-0">
                      <div className="px-4 py-3">
                        <p className="text-[13px] font-semibold"><span className="font-mono text-2xs text-ink-3">{p.code}</span> {p.name}</p>
                        <p className="text-2xs text-ink-3">{acres(p.areaMilliAcres)} · {p.village ?? '—'}{p.surveyNo ? ` · S.No ${p.surveyNo}` : ''}</p>
                        <p className="mt-0.5 flex items-center gap-1 text-2xs text-ink-3"><Droplets className="size-3" />{p.irrigation.replace('_', ' ')} · {p.tenure}{used < p.areaMilliAcres && <span className="text-positive"> · {acres(p.areaMilliAcres - used)} free</span>}</p>
                        {can('agriculture.cycle.create') && used < p.areaMilliAcres && <button className="mt-1 text-2xs font-medium text-brand hover:underline" onClick={() => setCycleFor(p)}>+ Crop on this plot</button>}
                      </div>
                      <div className="relative min-h-[64px] py-2">
                        <span className="absolute top-0 bottom-0 w-px bg-brand/40" style={{ left: x(new Date()) }} aria-hidden />
                        {!mine.length && <p className="px-3 py-3 text-[12px] text-ink-3">No crops yet</p>}
                        {mine.map((c, i) => {
                          const end = c.expectedHarvestDate ?? new Date(+new Date(c.sowingDate) + 120 * 86_400_000).toISOString();
                          const left = x(c.sowingDate);
                          const width = `max(56px, calc(${x(end)} - ${left}))`;
                          const pctYield = c.expectedYieldMilli ? Math.min(100, (c.harvestedMilli / c.expectedYieldMilli) * 100) : 0;
                          return (
                            <button key={c._id} onClick={() => setOpen(c)} title={`${c.crop} ${c.number}`}
                              className={cn('absolute h-[26px] overflow-hidden rounded-full bg-gradient-to-r text-left text-[11.5px] font-medium text-white shadow-sm transition hover:brightness-105 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none', CYCLE_STATUS[c.status].bar)}
                              style={{ left, width, top: 8 + (i % 2) * 30 }}>
                              {!!pctYield && <span className="absolute inset-y-0 left-0 bg-black/15" style={{ width: `${pctYield}%` }} aria-hidden />}
                              <span className="relative truncate px-2.5 leading-[26px] whitespace-nowrap">{c.crop}{c.variety ? ` · ${c.variety}` : ''} · {acres(c.areaMilliAcres)}</span>
                            </button>
                          );
                        })}
                        {mine.length > 1 && <div style={{ height: 30 }} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Panel>
        )}
      {!!cycles.length && (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {cycles.filter((c) => ['planned', 'growing', 'harvesting'].includes(c.status)).map((c) => <CycleCard key={c._id} c={c} plot={plots.find((p) => p._id === c.plotId)} onOpen={() => setOpen(c)} />)}
        </div>
      )}
      {plotOpen && <PlotDrawer onClose={() => setPlotOpen(false)} />}
      {cycleFor && <CycleDrawer plot={cycleFor === 'any' ? null : cycleFor} plots={plots} onClose={() => setCycleFor(null)} />}
      {open && <CycleDetail c={cycles.find((x) => x._id === open._id) ?? open} plot={plots.find((p) => p._id === open.plotId)} onClose={() => setOpen(null)} />}
    </>
  );
}

function CycleCard({ c, plot, onOpen }: { c: Cycle; plot?: Plot; onOpen: () => void }) {
  const age = daysBetween(c.sowingDate, new Date());
  const span = c.expectedHarvestDate ? daysBetween(c.sowingDate, c.expectedHarvestDate) : null;
  return (
    <button onClick={onOpen} className="glass rounded-panel p-4 text-left transition hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-[14px] font-semibold">{c.crop}{c.variety ? <span className="font-normal text-ink-2"> · {c.variety}</span> : ''}</p><p className="text-2xs text-ink-3">{plot?.code} {plot?.name} · {acres(c.areaMilliAcres)} · {c.season}</p></div>
        <Badge tone={CYCLE_STATUS[c.status].tone}>{CYCLE_STATUS[c.status].label}</Badge>
      </div>
      <div className="mt-3 flex items-baseline justify-between text-[12px] text-ink-2"><span>Day {Math.max(0, age)}{span ? ` of ~${span}` : ''}</span><span>{c.expectedHarvestDate ? `Harvest ~${date(c.expectedHarvestDate)}` : 'Harvest date not set'}</span></div>
      {span && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className={cn('h-full rounded-full bg-gradient-to-r', CYCLE_STATUS[c.status].bar)} style={{ width: `${Math.max(0, Math.min(100, (age / span) * 100))}%` }} /></div>}
      {!!c.harvestedMilli && <p className="mt-2 text-[12px]">Harvested <b className="tabular">{qty(c.harvestedMilli, c.produce?.unit)}</b>{c.expectedYieldMilli ? <span className="text-ink-3"> of ~{qty(c.expectedYieldMilli, c.produce?.unit)} expected</span> : ''}</p>}
    </button>
  );
}

function CycleDetail({ c, plot, onClose }: { c: Cycle; plot?: Plot; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: (status: string) => tenantApi.post(`/agriculture/cycles/${c._id}/status`, { status }),
    onSuccess: () => (toast.success('Crop cycle updated'), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Drawer open onClose={onClose} title={`${c.crop}${c.variety ? ` · ${c.variety}` : ''}`} subtitle={`${c.number} · ${plot?.code} ${plot?.name ?? ''}`}
      footer={<>{can('agriculture.cycle.edit') && NEXT[c.status].map((n, i) => <Button key={n.to} variant={i === 0 ? 'primary' : n.to === 'failed' ? 'danger' : 'secondary'} className={i === NEXT[c.status].length - 1 && i > 0 ? 'order-first mr-auto' : ''} loading={move.isPending && move.variables === n.to} onClick={() => move.mutate(n.to)}>{n.label}</Button>)}{!NEXT[c.status].length && <Button onClick={onClose}>Close</Button>}</>}>
      <div className="space-y-3 text-[13px]">
        <Badge tone={CYCLE_STATUS[c.status].tone}>{CYCLE_STATUS[c.status].label}</Badge>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <dt className="text-ink-3">Area</dt><dd>{acres(c.areaMilliAcres)}</dd>
          <dt className="text-ink-3">Season</dt><dd className="capitalize">{c.season}</dd>
          <dt className="text-ink-3">Sown</dt><dd>{date(c.sowingDate)}</dd>
          <dt className="text-ink-3">Expected harvest</dt><dd>{date(c.expectedHarvestDate)}</dd>
          <dt className="text-ink-3">Produce item</dt><dd>{c.produce?.name ?? '—'}</dd>
          <dt className="text-ink-3">Expected yield</dt><dd>{c.expectedYieldMilli ? qty(c.expectedYieldMilli, c.produce?.unit) : '—'}</dd>
          <dt className="text-ink-3">Harvested</dt><dd className="font-semibold">{qty(c.harvestedMilli, c.produce?.unit)}</dd>
          <dt className="text-ink-3">Last harvest</dt><dd>{date(c.lastHarvest ?? undefined)}</dd>
        </dl>
        {c.note && <p className="text-ink-2">{c.note}</p>}
        <p className="text-2xs text-ink-3">Record inputs and expenses under Inputs & expenses, harvests and sales under Harvest & sales. Closed cycles no longer accept entries.</p>
      </div>
    </Drawer>
  );
}

function PlotDrawer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const branches = useTenant((s) => s.session?.branches ?? []);
  const [f, setF] = useState({ code: '', name: '', branchId: branchId ?? '', village: '', surveyNo: '', area: null as number | null, soil: '', irrigation: 'borewell', tenure: 'owned' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post('/agriculture/plots', { code: f.code, name: f.name, branchId: f.branchId || branchId, village: f.village || undefined, surveyNo: f.surveyNo || undefined, areaMilliAcres: f.area ?? 0, soil: f.soil || undefined, irrigation: f.irrigation, tenure: f.tenure }),
    onSuccess: () => (toast.success('Plot added'), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Add a plot" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Add plot</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" error={errors.code}>{(p) => <Input {...p} className="font-mono uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="P4" />}</Field>
        <Field label="Area" error={errors.areaMilliAcres}>{(p) => <QtyInput {...p} unit="acres" value={f.area} onChange={(v) => setF({ ...f, area: v })} />}</Field>
        <Field label="Name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Canal side field" />}</Field>
        <Field label="Farm (branch)">{(p) => <Select {...p} value={f.branchId || branchId || ''} onChange={(e) => setF({ ...f, branchId: e.target.value })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
        <Field label="Village" optional>{(p) => <Input {...p} value={f.village} onChange={(e) => setF({ ...f, village: e.target.value })} />}</Field>
        <Field label="Survey no." optional>{(p) => <Input {...p} value={f.surveyNo} onChange={(e) => setF({ ...f, surveyNo: e.target.value })} />}</Field>
        <Field label="Soil" optional>{(p) => <Input {...p} value={f.soil} onChange={(e) => setF({ ...f, soil: e.target.value })} placeholder="Red loam" />}</Field>
        <Field label="Irrigation">{(p) => <Select {...p} value={f.irrigation} onChange={(e) => setF({ ...f, irrigation: e.target.value })}>{['borewell', 'canal', 'drip', 'sprinkler', 'open_well', 'rainfed'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</Select>}</Field>
        <Field label="Tenure">{(p) => <Select {...p} value={f.tenure} onChange={(e) => setF({ ...f, tenure: e.target.value })}><option value="owned">Owned</option><option value="leased">Leased</option></Select>}</Field>
      </div>
    </Drawer>
  );
}

function CycleDrawer({ plot, plots, onClose }: { plot: Plot | null; plots: Plot[]; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const farm = useFarm();
  const [f, setF] = useState({ plotId: plot?._id ?? plots[0]?._id ?? '', crop: '', variety: '', season: 'kharif', area: null as number | null, sowingDate: isoDay(), expectedHarvestDate: '', yieldQty: null as number | null, produceProductId: '', status: 'growing', newProduce: '', produceUnit: 'kg', produceHsn: '', produceTax: null as number | null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const thePlot = plots.find((p) => p._id === f.plotId);
  const used = (farm.data?.cycles ?? []).filter((c) => c.plotId === f.plotId && ['planned', 'growing', 'harvesting'].includes(c.status)).reduce((a, c) => a + c.areaMilliAcres, 0);
  const free = thePlot ? thePlot.areaMilliAcres - used : 0;
  // A new produce item needs its HSN and GST rate chosen here: nothing is assumed.
  const newProduceIncomplete = !f.produceProductId && !!f.newProduce.trim() && (!/^\d{4}(\d{2}){0,2}$/.test(f.produceHsn.trim()) || f.produceTax == null);
  const produceOptions = useMemo(() => {
    const seen = new Map<string, { _id: string; name: string; unit: string }>();
    for (const c of farm.data?.cycles ?? []) if (c.produce) seen.set(c.produce._id, c.produce);
    return [...seen.values()];
  }, [farm.data]);
  const save = useMutation({
    mutationFn: async () => {
      let produceProductId = f.produceProductId || undefined;
      if (!produceProductId && f.newProduce.trim()) {
        const p = await tenantApi.post<{ _id: string }>('/agriculture/produce', { name: f.newProduce.trim(), unit: f.produceUnit, hsn: f.produceHsn.trim(), taxRate: f.produceTax });
        produceProductId = p._id;
      }
      return tenantApi.post('/agriculture/cycles', { plotId: f.plotId, crop: f.crop, variety: f.variety || undefined, season: f.season, areaMilliAcres: f.area ?? free, sowingDate: f.sowingDate, expectedHarvestDate: f.expectedHarvestDate || undefined, expectedYieldMilli: f.yieldQty ?? undefined, produceProductId, status: f.status });
    },
    onSuccess: () => (toast.success('Crop cycle started'), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={560} title="New crop cycle" subtitle="One crop on (part of) a plot, from sowing to the last harvest."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.plotId || f.crop.trim().length < 2 || newProduceIncomplete} onClick={() => save.mutate()}>Start cycle</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Plot" className="col-span-2" hint={thePlot ? `${acres(free)} free of ${acres(thePlot.areaMilliAcres)}` : undefined}>{(p) => <Select {...p} value={f.plotId} onChange={(e) => setF({ ...f, plotId: e.target.value })}>{plots.map((x) => <option key={x._id} value={x._id}>{x.code} · {x.name}</option>)}</Select>}</Field>
        <Field label="Crop" error={errors.crop}>{(p) => <Input {...p} list="crops" value={f.crop} onChange={(e) => setF({ ...f, crop: e.target.value })} placeholder="Turmeric" />}</Field>
        <datalist id="crops">{['Turmeric', 'Banana', 'Paddy', 'Sugarcane', 'Coconut', 'Groundnut', 'Maize', 'Onion', 'Tapioca'].map((x) => <option key={x} value={x} />)}</datalist>
        <Field label="Variety" optional>{(p) => <Input {...p} value={f.variety} onChange={(e) => setF({ ...f, variety: e.target.value })} placeholder="Erode local / G9" />}</Field>
        <Field label="Season">{(p) => <Select {...p} value={f.season} onChange={(e) => setF({ ...f, season: e.target.value })}>{['kharif', 'rabi', 'summer', 'annual', 'perennial'].map((x) => <option key={x} value={x}>{x}</option>)}</Select>}</Field>
        <Field label="Area" error={errors.areaMilliAcres} hint="Blank = all free area">{(p) => <QtyInput {...p} unit="acres" value={f.area} onChange={(v) => setF({ ...f, area: v })} />}</Field>
        <Field label="Sowing / planting date" error={errors.sowingDate}>{(p) => <Input {...p} type="date" value={f.sowingDate} onChange={(e) => setF({ ...f, sowingDate: e.target.value })} />}</Field>
        <Field label="Expected harvest" optional error={errors.expectedHarvestDate}>{(p) => <Input {...p} type="date" value={f.expectedHarvestDate} onChange={(e) => setF({ ...f, expectedHarvestDate: e.target.value })} />}</Field>
        <Field label="Status">{(p) => <Select {...p} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="growing">Sown — growing</option><option value="planned">Planned</option></Select>}</Field>
        <Field label="Expected yield" optional>{(p) => <QtyInput {...p} unit={produceOptions.find((x) => x._id === f.produceProductId)?.unit ?? f.produceUnit} value={f.yieldQty} onChange={(v) => setF({ ...f, yieldQty: v })} />}</Field>
        <Field label="Produce (stock item harvested)" className="col-span-2" hint="Harvests go into stock as this item">{(p) => <Select {...p} value={f.produceProductId} onChange={(e) => setF({ ...f, produceProductId: e.target.value })}><option value="">{can('catalog.product.create') ? 'New produce item…' : 'Choose later'}</option>{produceOptions.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</Select>}</Field>
        {!f.produceProductId && can('catalog.product.create') && <>
          <Field label="New produce item" optional>{(p) => <Input {...p} value={f.newProduce} onChange={(e) => setF({ ...f, newProduce: e.target.value })} placeholder="Turmeric finger (dry)" />}</Field>
          <Field label="Unit">{(p) => <Select {...p} value={f.produceUnit} onChange={(e) => setF({ ...f, produceUnit: e.target.value })}>{['kg', 'quintal', 'tonne', 'bunch', 'nos', 'bag'].map((u) => <option key={u}>{u}</option>)}</Select>}</Field>
          {!!f.newProduce.trim() && <>
            <Field label="HSN code" error={errors.hsn} hint="4, 6 or 8 digits">{(p) => <Input {...p} inputMode="numeric" value={f.produceHsn} onChange={(e) => setF({ ...f, produceHsn: e.target.value })} placeholder="0910" />}</Field>
            <Field label="GST rate on sales" error={errors.taxRate}>{(p) => (
              <Select {...p} value={f.produceTax ?? ''} onChange={(e) => setF({ ...f, produceTax: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">Choose…</option>{[0, 500, 1200, 1800].map((r) => <option key={r} value={r}>{r / 100}%{r === 0 ? ' (exempt / nil)' : ''}</option>)}
              </Select>
            )}</Field>
            <p className="col-span-2 text-2xs text-ink-3">Fresh farm produce is usually nil-rated and processed produce often is not — check the HSN and rate for what you sell.</p>
          </>}
        </>}
      </div>
    </Drawer>
  );
}

