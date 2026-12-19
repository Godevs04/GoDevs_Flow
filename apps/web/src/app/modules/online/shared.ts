import type { Tone } from '../../../ui';

export interface OrderLine { productId: string; name: string; variantLabel?: string; sku?: string; image?: string; qtyMilli: number; unitPriceMinor: number; mrpMinor?: number; discountMinor: number; totalMinor: number; serialNos?: string[] }
export interface OnlineOrder {
  _id: string; number: string; status: OrderStatus; placedAt: string; customer: { name: string; phone: string; email?: string };
  shipTo: { line1: string; line2?: string; landmark?: string; city: string; state: string; stateCode: string; postalCode: string };
  lines: OrderLine[]; couponCode?: string; subtotalMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; roundOffMinor: number; totalMinor: number; interState?: boolean;
  paymentMethod: 'cod' | 'online'; paymentStatus: PaymentStatus; payment?: { method?: string; reference?: string; amountMinor?: number; at?: string; by?: string; receiptId?: string; receiptNumber?: string };
  refund?: { method?: string; reference?: string; amountMinor?: number; at?: string; by?: string; journalId?: string };
  reserved: boolean; invoiceId?: string; invoiceNumber?: string; creditNotes: { id: string; number: string; totalMinor: number; kind: string; at: string }[];
  courier?: { name?: string; awb?: string; trackingUrl?: string }; cancelReason?: string; note?: string;
  history?: { status: string; at: string; by: string; note?: string }[];
}
export type OrderStatus = 'new' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled' | 'rto' | 'returned';
export type PaymentStatus = 'cod_pending' | 'cod_collected' | 'pending' | 'paid' | 'refund_pending' | 'refunded' | 'not_applicable';

export const STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'info' },
  confirmed: { label: 'Confirmed', tone: 'violet' },
  packed: { label: 'Packed', tone: 'brand' },
  shipped: { label: 'Shipped', tone: 'accent' },
  delivered: { label: 'Delivered', tone: 'positive' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  rto: { label: 'Returned to origin', tone: 'warning' },
  returned: { label: 'Returned', tone: 'warning' },
};

export const PAYMENT: Record<PaymentStatus, { label: string; tone: Tone }> = {
  cod_pending: { label: 'COD due', tone: 'warning' },
  cod_collected: { label: 'COD collected', tone: 'positive' },
  pending: { label: 'Payment pending', tone: 'danger' },
  paid: { label: 'Paid online', tone: 'positive' },
  refund_pending: { label: 'Refund due', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'neutral' },
  not_applicable: { label: 'No payment', tone: 'neutral' },
};

export const COURIERS = ['India Post', 'DTDC', 'Delhivery', 'Blue Dart', 'Professional Couriers', 'ST Courier', 'Ekart', 'Xpressbees'];
