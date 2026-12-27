import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import type { Address } from '../../types';
import type { Seller } from '../sell/print/InvoiceDocument';
import { a4Page, box, cell, DocHeader, label, PrintShell, Signatures } from '../sell/print/PrintShell';

interface Payload {
  seller: Seller; terms?: string;
  customer?: { name?: string; phone?: string; email?: string; gstin?: string; address?: Address } | null;
  roomType?: { name: string; code: string } | null; room?: { number: string; floor?: string } | null;
  reservation: {
    number: string; status: string; guest?: { name?: string; phone?: string }; checkIn: string; checkOut: string; nights: number; adults?: number; children?: number; extraBeds?: number;
    rateMinor: number; extraBedRateMinor?: number; source?: string; note?: string; roomNumber?: string; roomTypeName?: string; checkedInAt?: string;
    idProof?: { type: string; number: string }; deposits: { number: string; amountMinor: number; method: string; at: string }[]; depositMinor?: number; depositLeftMinor?: number;
  };
  gst: { tariffMinor: number; taxRate: number; sac?: string } | null;
}

const ID: Record<string, string> = { aadhaar: 'Aadhaar', passport: 'Passport', driving_licence: 'Driving licence', voter_id: 'Voter ID', pan: 'PAN' };
const line = (k: string, v?: string | number | null) => <div style={{ display: 'flex', gap: '6px', borderBottom: '1px dotted #bbb', padding: '3px 0' }}><span style={{ width: '38%', color: '#555' }}>{k}</span><span style={{ fontWeight: 600 }}>{v ?? ''}</span></div>;

/** Guest registration card (Form C style details the front desk collects), signed by the guest at check-in. */
export function RegistrationCardPrintPage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['hotel', 'grc', id], queryFn: () => tenantApi.get<Payload>(`/hotel/reservations/${id}/registration-card`) });
  return (
    <PrintShell query={query} back={`/app/stays/${id}`} title={(d) => `Registration card ${d.reservation.number}`}>
      {(d) => <RegistrationCard d={d} />}
    </PrintShell>
  );
}

function RegistrationCard({ d }: { d: Payload }) {
  const { reservation: r, seller, customer: c } = d;
  const addr = c?.address ? [c.address.line1, c.address.line2, c.address.city, c.address.state, c.address.postalCode].filter(Boolean).join(', ') : '';
  return (
    <div style={a4Page}>
      <DocHeader seller={seller} title="GUEST REGISTRATION CARD" right={<>
        <div>Reservation: <b>{r.number}</b></div>
        <div>Arrival: {date(r.checkIn)}</div>
        <div>Departure: {date(r.checkOut)}</div>
        {r.checkedInAt && <div>Checked in: {dateTime(r.checkedInAt)}</div>}
      </>} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '10px' }}>
        <div>
          <div style={label}>Guest</div>
          {line('Name', r.guest?.name ?? c?.name)}
          {line('Phone', r.guest?.phone ?? c?.phone)}
          {line('Email', c?.email)}
          {line('Address', addr)}
          {line('Company GSTIN', c?.gstin)}
          {line('ID proof', r.idProof ? `${ID[r.idProof.type] ?? r.idProof.type} · ${r.idProof.number}` : '')}
          {line('Nationality', '')}
          {line('Arriving from / going to', '')}
          {line('Purpose of visit', '')}
        </div>
        <div>
          <div style={label}>Stay</div>
          {line('Room', [r.roomNumber ?? d.room?.number, d.room?.floor].filter(Boolean).join(' · ') || 'To be allotted')}
          {line('Room type', r.roomTypeName ?? d.roomType?.name)}
          {line('Nights', r.nights)}
          {line('Guests', `${r.adults ?? 1} adult(s)${r.children ? `, ${r.children} child(ren)` : ''}`)}
          {line('Extra beds', r.extraBeds ?? 0)}
          {line('Tariff per night', `${money(r.rateMinor)}${r.extraBeds && r.extraBedRateMinor ? ` + ${money(r.extraBedRateMinor * r.extraBeds)} extra bed` : ''}`)}
          {d.gst && line('GST on room', `${d.gst.taxRate / 100}%${d.gst.sac ? ` (SAC ${d.gst.sac})` : ''}`)}
          {line('Booked via', r.source?.replace('_', ' '))}
        </div>
      </div>
      {!!r.deposits.length && (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '10px' }}>
          <thead><tr style={{ borderTop: '1px solid #111', borderBottom: '1px solid #111', fontSize: '8.5pt', textAlign: 'left' }}><th style={cell}>Advance receipt</th><th style={cell}>Date</th><th style={cell}>Mode</th><th style={{ ...cell, textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{r.deposits.map((x) => <tr key={x.number}><td style={cell}>{x.number}</td><td style={cell}>{date(x.at)}</td><td style={cell}>{x.method.toUpperCase()}</td><td style={{ ...cell, textAlign: 'right' }}>{money(x.amountMinor)}</td></tr>)}</tbody>
        </table>
      )}
      {r.note && <p style={{ marginTop: '8px' }}>Note: {r.note}</p>}
      <div style={{ ...box, marginTop: '12px', fontSize: '8.5pt' }}>
        <div style={label}>Terms</div>
        <div>Check-out time is 11:00 AM. The guest is responsible for all charges on the folio and for any damage to hotel property. Valuables are at the guest's risk unless deposited with the front desk. Foreign nationals must produce passport and visa (Form C will be filed).</div>
        {d.terms && <div style={{ whiteSpace: 'pre-line' }}>{d.terms}</div>}
      </div>
      <Signatures left="Guest's signature" right={`Front office — ${seller.tradeName ?? seller.name ?? ''}`} />
    </div>
  );
}
