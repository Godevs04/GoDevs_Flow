import { useQuery } from '@tanstack/react-query';
import { amountInWords } from '@godevsflow/shared/billing';
import { useParams, useSearchParams } from 'react-router';
import { tenantApi } from '../../../../lib/api';
import { date, dateTime, money } from '../../../../lib/format';
import type { Address } from '../../../types';
import { Tabs, qty } from '../../../../ui';
import type { Seller } from '../../sell/print/InvoiceDocument';
import { a4Page, box, cell, DocHeader, label, PrintShell, Signatures, type DocPaper } from '../../sell/print/PrintShell';

type Doc = 'jobcard' | 'estimate' | 'token';

interface PrintLine { kind: 'part' | 'labour'; name: string; hsn?: string; unit?: string; qtyMilli: number; unitPriceMinor: number; amountMinor: number; taxRate: number; priceIncludesTax: boolean; warrantyCovered: boolean }
interface Payload {
  seller: Seller; terms?: string;
  job: {
    id: string; number: string; status: string; createdAt: string; promisedAt?: string; customer: { name: string; phone?: string }; complaint: string; diagnosis?: string;
    complaints?: { text: string }[]; inspection?: { item: string; result: string; note?: string }[]; technicians?: { name: string }[]; technician?: string;
    asset?: { kind?: string; brand?: string; model?: string; serialNo?: string; registrationNo?: string; notes?: string }; odometerKm?: number; fuelLevel?: string; priority?: string;
    estimate?: { status?: string; revision?: number; approvedMinor?: number; decidedBy?: string; decidedAt?: string; via?: string };
    insurance?: { insurer?: string; policyNo?: string; claimNo?: string };
    advanceMinor?: number; advanceLeftMinor?: number; advances?: { number: string; amountMinor: number; method: string; at: string }[]; warranty?: boolean;
  };
  vehicle?: { registrationNo: string; make?: string; model?: string; variant?: string; fuel?: string; year?: number; colour?: string; vin?: string; engineNo?: string } | null;
  customer?: { name?: string; phone?: string; gstin?: string; address?: Address } | null;
  lines: PrintLine[];
  totals?: { taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; roundOffMinor: number; totalMinor: number } | null;
}

const FUEL: Record<string, string> = { empty: 'Empty', quarter: '¼', half: '½', three_quarter: '¾', full: 'Full' };
const RESULT: Record<string, string> = { ok: 'OK', attention: 'Attention', replace: 'Replace', na: 'N/A' };
const km = (n?: number) => (n == null ? '—' : `${n.toLocaleString('en-IN')} km`);

/** Job card (workshop copy with inspection and sign-off), estimate (priced, GST as the invoice will be) and an 80 mm token. */
export function JobCardPrintPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const doc = (['jobcard', 'estimate', 'token'].includes(params.get('doc') ?? '') ? params.get('doc') : 'jobcard') as Doc;
  const query = useQuery({ queryKey: ['jobs', 'print', id], queryFn: () => tenantApi.get<Payload>(`/jobs/${id}/print`) });
  const paper: DocPaper = doc === 'token' ? 'thermal80' : 'a4';
  return (
    <PrintShell query={query} paper={paper} back={query.data?.vehicle ? `/app/workshop/jobs/${id}` : '/app/jobs'}
      title={(d) => `${doc === 'estimate' ? 'Estimate' : doc === 'token' ? 'Job token' : 'Job card'} ${d.job.number}`}
      toolbar={<Tabs<Doc> value={doc} onChange={(v) => setParams({ doc: v }, { replace: true })} items={[{ value: 'jobcard', label: 'Job card' }, { value: 'estimate', label: 'Estimate' }, { value: 'token', label: 'Token (80 mm)' }]} />}>
      {(d) => (doc === 'token' ? <JobToken d={d} /> : <JobDocument d={d} estimate={doc === 'estimate'} />)}
    </PrintShell>
  );
}

function JobDocument({ d, estimate }: { d: Payload; estimate: boolean }) {
  const { job: j, vehicle: v, seller } = d;
  const cust = d.customer ?? j.customer;
  const asset = v ? `${v.make ?? ''} ${v.model ?? ''}${v.variant ? ` ${v.variant}` : ''}`.trim() : [j.asset?.kind, j.asset?.brand, j.asset?.model].filter(Boolean).join(' ');
  const techs = j.technicians?.map((t) => t.name).join(', ') || j.technician;
  const parts = d.lines.filter((l) => l.kind === 'part');
  const labour = d.lines.filter((l) => l.kind === 'labour');
  const t = d.totals;
  const tax = t ? t.cgstMinor + t.sgstMinor + t.igstMinor : 0;
  const gst = (Boolean(seller.gstin) && !seller.composition) || tax > 0;
  const table = (rows: PrintLine[], heading: string) => (
    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '6px' }}>
      <thead><tr style={{ borderTop: '1px solid #111', borderBottom: '1px solid #111', fontSize: '8.5pt', textAlign: 'left' }}>
        <th style={cell}>#</th><th style={cell}>{heading}</th><th style={cell}>HSN/SAC</th><th style={{ ...cell, textAlign: 'right' }}>Qty</th>
        {estimate && <><th style={{ ...cell, textAlign: 'right' }}>Rate</th>{gst && <th style={{ ...cell, textAlign: 'right' }}>GST</th>}<th style={{ ...cell, textAlign: 'right' }}>Amount</th></>}
        {!estimate && <th style={cell}>Done</th>}
      </tr></thead>
      <tbody>{rows.map((l, i) => (
        <tr key={i}>
          <td style={cell}>{i + 1}</td>
          <td style={cell}>{l.name}{l.warrantyCovered && <span style={{ fontSize: '8pt', color: '#555' }}> (warranty — no charge)</span>}</td>
          <td style={cell}>{l.hsn ?? ''}</td>
          <td style={{ ...cell, textAlign: 'right' }}>{qty(l.qtyMilli, l.unit)}</td>
          {estimate && <><td style={{ ...cell, textAlign: 'right' }}>{money(l.unitPriceMinor)}</td>{gst && <td style={{ ...cell, textAlign: 'right' }}>{l.taxRate / 100}%</td>}<td style={{ ...cell, textAlign: 'right' }}>{money(l.warrantyCovered ? 0 : l.amountMinor)}</td></>}
          {!estimate && <td style={cell}>☐</td>}
        </tr>
      ))}</tbody>
    </table>
  );
  return (
    <div style={a4Page}>
      <DocHeader seller={seller} title={estimate ? 'ESTIMATE' : 'JOB CARD'} right={<>
        <div>No: <b>{j.number}</b>{estimate && j.estimate?.revision && j.estimate.revision > 1 ? ` (rev ${j.estimate.revision})` : ''}</div>
        <div>Date: {dateTime(j.createdAt)}</div>
        {j.promisedAt && <div>Promised: {dateTime(j.promisedAt)}</div>}
        {seller.branchName && <div>Branch: {seller.branchName}</div>}
      </>} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', margin: '10px 0' }}>
        <div style={box}>
          <div style={label}>Customer</div>
          <div style={{ fontWeight: 600 }}>{cust?.name}</div>
          {cust?.phone && <div>Ph: {cust.phone}</div>}
          {d.customer?.gstin && <div>GSTIN: {d.customer.gstin}</div>}
          {d.customer?.address?.city && <div>{[d.customer.address.line1, d.customer.address.city].filter(Boolean).join(', ')}</div>}
        </div>
        <div style={box}>
          <div style={label}>{v ? 'Vehicle' : 'Item'}</div>
          <div style={{ fontWeight: 600 }}>{v?.registrationNo ?? j.asset?.registrationNo ?? asset}</div>
          {v && <div>{asset}{v.fuel ? ` · ${v.fuel}` : ''}{v.year ? ` · ${v.year}` : ''}{v.colour ? ` · ${v.colour}` : ''}</div>}
          {!v && j.asset?.serialNo && <div>Serial: {j.asset.serialNo}</div>}
          {v?.vin && <div>VIN: {v.vin}{v.engineNo ? ` · Engine: ${v.engineNo}` : ''}</div>}
          {v && <div>Odometer: {km(j.odometerKm)}{j.fuelLevel ? ` · Fuel: ${FUEL[j.fuelLevel] ?? j.fuelLevel}` : ''}</div>}
          {j.insurance?.insurer && <div>Insurance: {j.insurance.insurer}{j.insurance.claimNo ? ` · Claim ${j.insurance.claimNo}` : ''}</div>}
        </div>
      </div>
      <div style={box}>
        <div style={label}>Customer's complaints</div>
        {(j.complaints?.length ? j.complaints.map((c) => c.text) : [j.complaint]).map((c, i) => <div key={i}>{i + 1}. {c}</div>)}
        {j.diagnosis && <><div style={{ ...label, marginTop: '6px' }}>Diagnosis</div><div>{j.diagnosis}</div></>}
        {techs && <div style={{ marginTop: '4px' }}>Technician: <b>{techs}</b></div>}
      </div>
      {!estimate && !!j.inspection?.length && (
        <div style={{ marginTop: '8px' }}>
          <div style={label}>Inspection at intake</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '16px', fontSize: '9pt' }}>
            {j.inspection.map((x, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dotted #ccc', padding: '2px 0' }}><span>{x.item}{x.note ? ` — ${x.note}` : ''}</span><b>{RESULT[x.result] ?? x.result}</b></div>)}
          </div>
        </div>
      )}
      {!!parts.length && table(parts, 'Spare parts')}
      {!!labour.length && table(labour, 'Labour')}
      {!d.lines.length && <p style={{ marginTop: '8px', color: '#555' }}>No parts or labour on the job yet.</p>}
      {estimate && t && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
          <table style={{ borderCollapse: 'collapse', minWidth: '45%' }}>
            <tbody>
              {gst && <tr><td style={cell}>Taxable value</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.taxableMinor)}</td></tr>}
              {!gst ? null : t.igstMinor ? <tr><td style={cell}>IGST</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.igstMinor)}</td></tr> : <>
                <tr><td style={cell}>CGST</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.cgstMinor)}</td></tr>
                <tr><td style={cell}>SGST</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.sgstMinor)}</td></tr></>}
              {!!t.roundOffMinor && <tr><td style={cell}>Round off</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.roundOffMinor)}</td></tr>}
              <tr style={{ fontWeight: 700 }}><td style={cell}>Estimated total</td><td style={{ ...cell, textAlign: 'right' }}>{money(t.totalMinor)}</td></tr>
              {!!j.advanceLeftMinor && <tr><td style={cell}>Less advance received</td><td style={{ ...cell, textAlign: 'right' }}>− {money(j.advanceLeftMinor)}</td></tr>}
              {!!j.advanceLeftMinor && <tr style={{ fontWeight: 700 }}><td style={cell}>Balance on delivery</td><td style={{ ...cell, textAlign: 'right' }}>{money(Math.max(0, t.totalMinor - j.advanceLeftMinor))}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {estimate && t && <p style={{ marginTop: '4px', fontSize: '9pt' }}>Amount in words: {amountInWords(t.totalMinor)}{gst ? ` (GST ${money(tax)} included)` : ''}</p>}
      {!estimate && !!j.advances?.length && (
        <p style={{ marginTop: '8px' }}>Advance received: {j.advances.map((a) => `${money(a.amountMinor)} (${a.method}, receipt ${a.number}, ${date(a.at)})`).join('; ')}</p>
      )}
      <div style={{ marginTop: '10px', fontSize: '8.5pt', color: '#333' }}>
        {estimate
          ? <p>This is an estimate, not {gst ? 'a tax invoice' : 'a bill'}. Prices {gst ? 'are inclusive of GST as shown and ' : ''}are valid for 7 days. Additional work found during repair will be done only after your approval.{j.estimate?.status === 'approved' && j.estimate.decidedBy ? ` Approved by ${j.estimate.decidedBy}${j.estimate.via ? ` via ${j.estimate.via.replace('_', ' ')}` : ''}${j.estimate.decidedAt ? ` on ${date(j.estimate.decidedAt)}` : ''}.` : ''}</p>
          : <p>I authorise the above work and road testing of the vehicle. Valuables left in the vehicle are at the owner's risk. Parts replaced will be returned on request. Vehicles not collected within 3 days of intimation may attract parking charges.</p>}
        {d.terms && <p style={{ whiteSpace: 'pre-line' }}>{d.terms}</p>}
      </div>
      <Signatures left={estimate ? 'Customer approval — signature and date' : "Customer's signature"} right={`For ${seller.tradeName ?? seller.name ?? ''} — service advisor`} />
    </div>
  );
}

/** 80 mm token handed to the customer at intake: job number, vehicle, promise time and the advance taken. */
function JobToken({ d }: { d: Payload }) {
  const { job: j, vehicle: v, seller } = d;
  return (
    <div style={{ width: '80mm', padding: '4mm', fontFamily: 'Inter, Arial, sans-serif', fontSize: '9pt', color: '#000', background: '#fff', boxSizing: 'border-box' }}>
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '11pt' }}>{seller.tradeName ?? seller.name}</div>
      {seller.phone && <div style={{ textAlign: 'center' }}>Ph: {seller.phone}</div>}
      <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />
      <div style={{ textAlign: 'center', fontSize: '8pt' }}>JOB TOKEN</div>
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '14pt' }}>{j.number}</div>
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '12pt', letterSpacing: '0.06em' }}>{v?.registrationNo ?? j.asset?.registrationNo ?? j.asset?.serialNo ?? ''}</div>
      <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />
      <div>Customer: {j.customer.name}</div>
      <div>In: {dateTime(j.createdAt)}</div>
      {j.promisedAt && <div>Promised: <b>{dateTime(j.promisedAt)}</b></div>}
      {v && <div>Odometer: {km(j.odometerKm)}</div>}
      {!!j.advanceMinor && <div>Advance paid: <b>{money(j.advanceMinor)}</b></div>}
      <div style={{ borderTop: '1px dashed #000', margin: '4px 0' }} />
      <div style={{ textAlign: 'center', fontSize: '8pt' }}>Show this token when you collect. Thank you!</div>
    </div>
  );
}
