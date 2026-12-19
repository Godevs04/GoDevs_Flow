/**
 * A controllable clock for the seed process only. Business history (invoices, stock movements,
 * journals) is created through the real services, which stamp records with `new Date()`; moving
 * this clock lets 30+ days of history be recorded on the days they "happened".
 */
const RealDate = Date;
let offsetMs = 0;

class SeedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offsetMs);
    else super(...(args as [string | number | Date]));
  }
  static override now() {
    return RealDate.now() + offsetMs;
  }
}

export function installClock() {
  (globalThis as { Date: DateConstructor }).Date = SeedDate as unknown as DateConstructor;
}

/**
 * Set the current time; `null` returns to real time. The seed never runs ahead of real time: a later
 * moment (a step "today" at a fixed hour while seeding early in the morning) is held 30 seconds before now.
 */
export function setClock(at: Date | null) {
  offsetMs = at ? Math.min(at.getTime(), RealDate.now() - 30_000) - RealDate.now() : 0;
}

export const realNow = () => new RealDate(RealDate.now());
