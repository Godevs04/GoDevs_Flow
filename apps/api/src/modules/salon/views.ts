/**
 * API shapes of salon records: client snapshots nested as `customer`, child tables under the old array
 * names (`items`, `redemptions`, `services`).
 */
import type { Prisma } from '../../generated/prisma/client';

export const PLAN_INCLUDE = { items: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.SalonPackagePlanInclude;
export const PACKAGE_INCLUDE = {
  items: { orderBy: { lineNo: 'asc' } },
  redemptions: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.SalonPackageInclude;
export const APPOINTMENT_INCLUDE = { services: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.AppointmentInclude;

type Snap = { customerName?: string | null; customerPhone?: string | null };
const customer = (s: Snap) => ({ name: s.customerName ?? undefined, phone: s.customerPhone ?? undefined });

export function planOut<T extends { items: { serviceId: string; name: string; sessions: number }[] }>(p: T) {
  return { ...p, items: p.items.map((i) => ({ serviceId: i.serviceId, name: i.name, sessions: i.sessions })) };
}

type PackageRow = Snap & {
  expiresAt: Date | null;
  items: { id: string; serviceId: string; name: string; sessions: number; used: number; sessionValueMinor: number }[];
  redemptions?: { at: Date; serviceId: string; name: string; staffId: string | null; staffName: string | null; invoiceId: string; invoiceNumber: string; appointmentId: string | null; sessionValueMinor: number }[];
};

/** A sold package in the API shape, with `expired` worked out at `now`. */
export function packageOut<T extends PackageRow>(p: T, now = Date.now()) {
  const { customerName, customerPhone, items, redemptions, ...rest } = p;
  return {
    ...(rest as Omit<T, keyof PackageRow>),
    expiresAt: p.expiresAt,
    customer: customer({ customerName, customerPhone }),
    items: items.map((i) => ({ serviceId: i.serviceId, name: i.name, sessions: i.sessions, used: i.used, sessionValueMinor: i.sessionValueMinor })),
    redemptions: (redemptions ?? []).map((r) => ({
      at: r.at, serviceId: r.serviceId, name: r.name, staffId: r.staffId ?? undefined, staffName: r.staffName ?? undefined,
      invoiceId: r.invoiceId, invoiceNumber: r.invoiceNumber, appointmentId: r.appointmentId ?? undefined, sessionValueMinor: r.sessionValueMinor,
    })),
    expired: Boolean(p.expiresAt && +p.expiresAt < now),
  };
}

export function membershipOut<T extends Snap>(m: T) {
  const { customerName, customerPhone, ...rest } = m;
  return { ...(rest as Omit<T, keyof Snap>), customer: customer({ customerName, customerPhone }) };
}

/** A shared-book appointment (APPOINTMENT_INCLUDE) as the salon screens read it: `customer`, `services`, `serviceIds`. */
export function appointmentOut<T extends Snap & { services: { productId: string; name: string | null; minutes: number; priceMinor: number }[] }>(a: T) {
  const { customerName, customerPhone, services, ...rest } = a;
  return {
    ...(rest as Omit<T, keyof Snap | 'services'>),
    customer: customer({ customerName, customerPhone }),
    serviceIds: services.map((s) => s.productId),
    services: services.map((s) => ({ productId: s.productId, name: s.name, minutes: s.minutes, priceMinor: s.priceMinor })),
  };
}
