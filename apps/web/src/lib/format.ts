import { formatMoney } from '@godevsflow/shared/money';

export const money = (minor: number | undefined | null) => (minor == null ? '—' : formatMoney(BigInt(minor)));
/** Behind a price of ours: whether GST comes on top. The rate is the server's; it is 0 while TeamGoDevs is not registered. */
export const plusGst = (gstRate?: number) => (gstRate ? ' + GST' : '');

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export const date = (v?: string | Date | null) => (v ? dateFmt.format(new Date(v)) : '—');
/**
 * The day in India, YYYY-MM-DD, whatever the clock of this computer is set to: the server counts days that way.
 * `toISOString()` would still say yesterday until 5:30 in the morning.
 */
export const indiaDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const dateTime = (v?: string | Date | null) => (v ? dateTimeFmt.format(new Date(v)) : '—');

export function daysUntil(v?: string | null): number | null {
  if (!v) return null;
  return Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000);
}

export function relative(v: string | Date): string {
  const diff = (Date.now() - new Date(v).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86_400) return `${Math.floor(diff / 86_400)} d ago`;
  return date(v);
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

export const INDUSTRY_LABEL: Record<string, string> = {
  restaurant: 'Restaurant', retail: 'Retail', boutique: 'Boutique', supermarket: 'Supermarket', wholesale: 'Wholesale',
  pharmacy: 'Pharmacy', electronics: 'Electronics', manufacturing: 'Manufacturing', hotel: 'Hotel', healthcare: 'Clinic',
  salon: 'Salon & spa', automobile: 'Automobile', construction: 'Construction', education: 'Education', logistics: 'Logistics',
  'real-estate': 'Real estate', services: 'Services', agriculture: 'Agriculture', ecommerce: 'E-commerce', footwear: 'Footwear', dairy: 'Dairy and packaged foods', other: 'Other',
};

/** "1 tenant", "3 tenants" (Indian grouping for large counts). */
export const countOf = (n: number, singular: string, pluralForm = `${singular}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? singular : pluralForm}`;
