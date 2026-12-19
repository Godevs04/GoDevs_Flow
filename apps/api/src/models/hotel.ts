/**
 * Hotel & hospitality pack: room types, rooms, reservations with their folio, the room-night
 * ledgers that make double-booking impossible, and the housekeeping log. Same conventions as
 * business.ts: integer paise, tenant-scoped through `tenantModel`, branch-scoped where it applies.
 *
 * Stay dates are hotel business dates as `YYYY-MM-DD` strings (India time). A stay occupies the
 * nights `checkIn ≤ night < checkOut`.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

export const ROOM_STATUSES = ['vacant_clean', 'vacant_dirty', 'occupied', 'out_of_order'] as const;
export const STAY_STATUSES = ['booked', 'checked_in', 'checked_out', 'cancelled', 'no_show'] as const;
export const CHARGE_KINDS = ['room', 'extra_bed', 'laundry', 'minibar', 'fnb', 'other', 'cancellation'] as const;
export const ID_PROOFS = ['aadhaar', 'passport', 'driving_licence', 'voter_id', 'pan', 'other'] as const;

export const RoomType = tenantModel('RoomType', 'hotelRoomTypes', {
  branchId: { type: ObjectId, required: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, uppercase: true, trim: true },
  /** Rack rate per night, GST-exclusive. */
  rateMinor: { type: Number, required: true },
  extraBedRateMinor: { type: Number, default: 0 },
  maxOccupancy: { type: Number, default: 2 },
  maxExtraBeds: { type: Number, default: 1 },
  description: String,
  /** The service product room nights are invoiced on; its SAC and GST rate are the tenant's choice. */
  productId: { type: ObjectId, required: true },
  archivedAt: Date,
}, [[{ branchId: 1, code: 1 }, { unique: true }]]);

export const Room = tenantModel('Room', 'hotelRooms', {
  branchId: { type: ObjectId, required: true },
  number: { type: String, required: true, trim: true },
  roomTypeId: { type: ObjectId, required: true },
  floor: { type: String, default: 'Ground' },
  status: { type: String, enum: ROOM_STATUSES, default: 'vacant_clean' },
  hk: {
    _id: false,
    assigneeId: ObjectId,
    assigneeName: String,
    assignedAt: Date,
    note: String,
    since: Date,
  },
  currentReservationId: ObjectId,
  archivedAt: Date,
}, [[{ branchId: 1, number: 1 }, { unique: true }], [{ branchId: 1, status: 1 }], [{ roomTypeId: 1 }]]);

/** One document per room per night held by a reservation. The unique index is the double-booking guard. */
export const RoomNight = tenantModel('RoomNight', 'hotelRoomNights', {
  branchId: { type: ObjectId, required: true },
  roomId: { type: ObjectId, required: true },
  night: { type: String, required: true },
  reservationId: { type: ObjectId, required: true },
}, [[{ roomId: 1, night: 1 }, { unique: true }], [{ reservationId: 1 }]]);

/** Reservations held per room type per night (allocated or not); never exceeds the type's room count. */
export const RoomTypeNight = tenantModel('RoomTypeNight', 'hotelRoomTypeNights', {
  roomTypeId: { type: ObjectId, required: true },
  night: { type: String, required: true },
  held: { type: Number, default: 0 },
}, [[{ roomTypeId: 1, night: 1 }, { unique: true }]]);

const chargeDef = {
  kind: { type: String, enum: CHARGE_KINDS, required: true },
  /** For room and extra-bed charges: the night it is for (idempotency of the night audit). */
  night: String,
  date: { type: Date, default: () => new Date() },
  productId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  qtyMilli: { type: Number, required: true },
  unitPriceMinor: { type: Number, required: true },
  amountMinor: { type: Number, required: true },
  note: String,
  ref: { _id: false, kind: String, id: ObjectId, number: String },
  postedBy: String,
  voidedAt: Date,
  voidedBy: String,
  voidReason: String,
};

export const HotelReservation = tenantModel('HotelReservation', 'hotelReservations', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  guest: { _id: false, name: String, phone: String },
  roomTypeId: { type: ObjectId, required: true },
  roomTypeName: String,
  roomId: ObjectId,
  roomNumber: String,
  checkIn: { type: String, required: true },
  checkOut: { type: String, required: true },
  nights: Number,
  adults: { type: Number, default: 1 },
  children: { type: Number, default: 0 },
  extraBeds: { type: Number, default: 0 },
  /** Agreed tariff per night, GST-exclusive. */
  rateMinor: { type: Number, required: true },
  extraBedRateMinor: { type: Number, default: 0 },
  source: { type: String, enum: ['walk_in', 'phone', 'website', 'ota', 'corporate', 'travel_agent'], default: 'phone' },
  note: String,
  status: { type: String, enum: STAY_STATUSES, default: 'booked' },
  idProof: { _id: false, type: { type: String, enum: ID_PROOFS }, number: String },
  guestsCount: Number,
  checkedInAt: Date,
  checkedOutAt: Date,
  deposits: [{ _id: false, key: String, receiptId: ObjectId, number: String, amountMinor: Number, method: String, reference: String, at: Date, by: String }],
  refunds: [{ _id: false, key: String, journalId: ObjectId, amountMinor: Number, method: String, at: Date, by: String, note: String }],
  depositMinor: { type: Number, default: 0 },
  depositAppliedMinor: { type: Number, default: 0 },
  refundedMinor: { type: Number, default: 0 },
  charges: [chargeDef],
  invoiceId: ObjectId,
  invoiceNumber: String,
  invoiceIds: [ObjectId],
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  idempotencyKey: String,
  createdBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }],
  [{ branchId: 1, status: 1, checkIn: 1 }],
  [{ branchId: 1, status: 1, checkOut: 1 }],
  [{ customerId: 1 }],
  [{ roomId: 1, status: 1 }],
  [{ 'charges.ref.id': 1 }],
]);

export const HousekeepingLog = tenantModel('HousekeepingLog', 'hotelHousekeepingLogs', {
  branchId: { type: ObjectId, required: true },
  roomId: { type: ObjectId, required: true },
  roomNumber: String,
  from: String,
  to: String,
  action: { type: String, enum: ['status', 'assign', 'checkout', 'checkin'], default: 'status' },
  assigneeName: String,
  note: String,
  by: String,
  at: { type: Date, default: () => new Date() },
}, [[{ branchId: 1, at: -1 }], [{ roomId: 1, at: -1 }]]);

/**
 * Hotel settings (one per organisation). `gstSlabs` decides the GST rate of room nights from the tariff
 * actually charged for the night (room + extra beds, before GST): the first slab whose `upToMinor` is at
 * least the tariff applies; the last slab has no upper limit. An empty table means "use the GST rate set
 * on the room type". The defaults are seeded in hotel.service.ts and are not law: the hotel must check
 * them against the current GST notification and edit them in Rooms → GST slabs.
 */
export const HotelSettings = tenantModel('HotelSettings', 'hotelSettings', {
  gstSlabs: { type: [{ _id: false, upToMinor: { type: Number, default: null }, taxRate: { type: Number, required: true } }], default: undefined },
  updatedBy: String,
}, [[{}, { unique: true }]]);

/**
 * Rooms on the books for one branch on one night, written by the night audit, so occupancy for past
 * nights is measured against the rooms that existed (and were in service) then, not today's count.
 */
export const RoomInventoryNight = tenantModel('RoomInventoryNight', 'hotelRoomInventoryNights', {
  branchId: { type: ObjectId, required: true },
  night: { type: String, required: true },
  rooms: { type: Number, required: true },
  outOfOrder: { type: Number, default: 0 },
  byType: [{ _id: false, roomTypeId: ObjectId, rooms: Number, outOfOrder: Number }],
  at: { type: Date, default: () => new Date() },
}, [[{ branchId: 1, night: 1 }, { unique: true }], [{ night: 1 }]]);
