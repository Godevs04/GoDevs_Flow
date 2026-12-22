/**
 * API shape of a vehicle: the owner snapshot and the last reminder are columns in the table and nested
 * objects for the web app (`customer: { name, phone }`, `lastReminder: { at, by, outcome, note }`).
 */
export interface VehicleRow {
  customerName: string | null;
  customerPhone: string | null;
  lastReminderAt: Date | null;
  lastReminderBy: string | null;
  lastReminderOutcome: string | null;
  lastReminderNote: string | null;
}

export function vehicleView<T extends VehicleRow>(v: T) {
  const { customerName, customerPhone, lastReminderAt, lastReminderBy, lastReminderOutcome, lastReminderNote, ...rest } = v;
  return {
    ...rest,
    customer: { name: customerName, phone: customerPhone },
    lastReminder: lastReminderAt ? { at: lastReminderAt, by: lastReminderBy, outcome: lastReminderOutcome, note: lastReminderNote } : null,
  };
}
