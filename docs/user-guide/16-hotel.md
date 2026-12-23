# Hotel

The hotel pack runs a small or mid-size property: room types and tariffs, reservations, check-in with ID proof,
the guest folio, night audit, check-out into one GST invoice, housekeeping, and occupancy reports. It needs the
CRM and billing (POS) modules, because every guest is a customer and every stay ends in a normal sales invoice.

Demo business: *Nila View Residency*, Fern Hill, Ooty. One hotel branch (*Nila View, Fern Hill*, code FRN) with 24
rooms: 18 *Deluxe Valley View* rooms (₹3,800 a night + 5 % GST) and 6 *Heritage Suites* (₹8,200 a night + 18 % GST).
Room 308 is out of order. The demo holds a month of bookings, stays, night audits, cancellations and a no-show.

| Who | Sign in as | Sees |
|---|---|---|
| Owner | `owner@nilaview.demo` | Everything (the Owner role has every permission). |
| Front office | `frontdesk@nilaview.demo` | Front desk, room chart, folios, check-in and check-out, advances. Not refunds, cancellations or voiding charges. |
| Housekeeping supervisor | `housekeeping@nilaview.demo` | Housekeeping board: assign rooms, mark clean, take rooms out of order. |
| Hotel manager | `manager@nilaview.demo` | Branch manager: everything in the hotel, including refunds, cancellations, voids and tariffs. |
| Accounts | `accounts@nilaview.demo` | Accountant: books, invoices and the occupancy report. The front desk and folios are not on this role. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

## Who can do what

| Action | Permission | Built-in roles that have it |
|---|---|---|
| See the front desk, room chart and folios | `hotel.reservation.view` | Front office, Housekeeping, Branch manager |
| Take a reservation | `hotel.reservation.create` | Front office, Branch manager |
| Check in, change dates, allocate or move a room | `hotel.reservation.edit` | Front office, Branch manager |
| Post charges, take advances, run the night audit | `hotel.folio.create` | Front office, Branch manager |
| Check out and bill | `hotel.reservation.edit` **and** `pos.sale.create` | Front office, Branch manager |
| Void a folio charge | `hotel.folio.void` | Branch manager |
| Refund an advance | `hotel.folio.refund` | Branch manager |
| Cancel a booking or mark a no-show | `hotel.reservation.void` | Branch manager |
| Add room types and rooms, change tariffs, book at a non-rack rate | `hotel.room.manage` | Branch manager |
| Mark rooms clean or dirty | `hotel.housekeeping.edit` | Housekeeping, Branch manager |
| Assign rooms, put rooms out of order or back in service | `hotel.housekeeping.manage` | Housekeeping, Branch manager |
| Occupancy & ADR report | `hotel.report.view` | Branch manager, Accountant |

Owner and Organisation admin have all of these.

## Rooms and rates

**Hotel → Rooms & rates** lists room types and the rooms in each.

![Rooms and rates](screenshots/hotel-rooms.png)

A **room type** has a name, a short code (2–10 letters or digits, unique in the branch), the tariff per night
**before GST**, the extra-bed charge per night, how many people it sleeps, how many extra beds it takes, the
**GST rate on the tariff** and the SAC (996311 unless you change it). The room type's GST rate has no default: you
must choose it. It is used only when the GST slab table below is empty.

Saving a room type also creates a service product, *Room tariff — <name>*, that the invoice bills nights on.
Changing the tariff, GST rate or SAC of a type updates that product too. A stay keeps the tariff agreed when it was
booked; changing the type's tariff affects new bookings only.

A **room** has a number (unique), a floor and a type. A room cannot change type, or be retired, while it has an open
(booked or in-house) reservation; move those reservations first. Retired rooms disappear from the chart and stop
counting towards availability.

### GST slabs for room nights

The **GST slabs for room nights** panel on the same page decides the GST rate of each room night from the tariff
actually charged that night (room plus extra beds, before GST). Every night is checked on its own, so a discounted
or negotiated tariff gets the slab it falls in.

The product starts with these slabs, which follow the rates notified with effect from 22 September 2025:

| Tariff per night | GST |
|---|---|
| Up to ₹7,500 | 5 % (without input tax credit) |
| Above ₹7,500 | 18 % |

These are only starting values, not law built into the product. GST rates and thresholds change by notification:
check them with your tax adviser before you rely on them. To change them, click **Edit slabs** (needs
`hotel.room.manage`): set **Tariff per night up to** and the **GST** rate for each slab, **Add slab** for more (up
to 8), and **Save slabs**. Limits must increase from slab to slab, and the last slab has no upper limit. **Use room
type rates instead** empties the table, so each room type's own GST rate applies again. Every change is written to
the audit log.

## Front desk

**Hotel → Front desk** is the working screen for the day.

![Front desk](screenshots/hotel-front-desk.png)

The header shows the **business date** (today in India time) and tonight's occupancy. The tiles count guests in
house, arrivals due (overdue arrivals are flagged), departures due, and rooms that are vacant and clean, vacant
and dirty, or out of order. Below are three lanes:

- **Arrivals** — bookings due today or earlier that have not checked in, each with **Check in**.
- **Departures** — in-house guests whose departure date is today or past, each with **Check out**.
- **In house** — everyone staying tonight. The advance still held is shown on the line.

Click any guest to open their reservation and folio. The **All reservations** tab searches by guest name, phone,
reservation number, room or invoice number, and filters by status (*Booked, In house, Checked out, Cancelled,
No-show*). The screen refreshes every minute.

## Taking a reservation

Click **New reservation** (front desk or room chart). Enter or pick the guest, the room type, arrival and
departure dates, adults and children, and the source (*Phone, Walk-in, Website, Online travel agent, Corporate,
Travel agent*). For a company guest you can enter the company GSTIN; the invoice is raised to the guest record you
choose, so book a corporate stay under the company's customer record if the invoice must carry its GSTIN.
You can pick a room now or **Allocate later**.

What the server checks:

- Arrival cannot be in the past; departure must be after arrival; a stay is at most 60 nights.
- Adults plus children cannot exceed what the type sleeps plus its extra beds.
- **No double booking.** Every night of the stay holds one room of the type; if the type is sold out on any night,
  the booking is refused with that night named. If you chose a room, that room is held night by night and can never
  be sold twice for the same night, even if two desks save at the same moment.
- A room must be of the chosen type, of the same branch, and not out of order. Out-of-order rooms are not counted
  as sellable, so while a room is out of order its type can be booked for one room fewer.
- The tariff defaults to the type's rack rate. Booking at a different rate needs `hotel.room.manage`.
- A new guest is matched by phone number; if the phone is already registered, that customer is reused.

You can take an **advance** while booking (needs `hotel.folio.create`). Reservations get a number from the branch's own `RES` series.

**Walk-in** opens the same form with source *Walk-in* and a **Save & check in** button that goes straight to the
check-in dialog.

## Room chart

**Hotel → Room chart** is a tape chart: rooms down the side grouped by type, 14 nights across.

![Room chart](screenshots/hotel-room-chart.png)

Each bar is a stay, from arrival afternoon to departure morning, coloured by status; click it to open the
reservation. The row under each type name shows how many rooms of that type are still free each night (red at
zero). Bookings without a room appear in an **Unassigned** row under their type. Click an empty night on a room to
book that room from that night. Out-of-order rooms are hatched and cannot be booked from the chart. Use the arrows
or the date box to move a week at a time.

## Advances

Open a reservation and click **Advance** to take money before or during the stay (cash, UPI, card or bank
transfer, with a reference). An advance is a real customer receipt (from the `RCT` receipt series): it debits cash or bank and
credits the guest's account in the books, so the guest's ledger shows a credit until the stay is invoiced. Advances
can only be taken on booked or in-house reservations.

A cash advance goes into your open cash shift at that branch, with the guest and reservation shown on the shift. A cash
refund needs an open shift and leaves the same drawer.

## Checking a guest in

From **Arrivals**, or the reservation's **Check in** button:

1. Choose the room (if none is allocated) — it must be of the booked type and **vacant and clean**.
2. Enter the ID proof type (Aadhaar, passport, driving licence, voter ID, PAN or other) and number (at least 4
   characters). The full number is shown only to users who can edit reservations; others see the last four digits.
3. Confirm adults and children, and add extra beds if needed. The server refuses more guests than the type sleeps
   plus the extra beds you add, and more extra beds than the type allows.

Check-in is allowed from the arrival date until the day before departure. To check a guest in early, change the
dates first. The room becomes *Occupied* and the housekeeping log records the change.

**Registration card** on the reservation prints a guest registration card on A4 for the guest to sign: the stay,
guest, ID proof, room, tariff with its GST rate, and advances taken. An Aadhaar number is always printed masked,
showing only the last four digits. Other ID numbers are printed in full only for users who can edit reservations
(`hotel.reservation.edit`); everyone else sees the last four digits.

![Guest registration card](screenshots/hotelPrints-registration-card.png)

**Change dates** (or **Extend / shorten** for an in-house guest) holds any new nights and releases dropped ones;
for an in-house guest only the departure can change. **Allocate room / Move room** changes the room; for an
in-house guest the move takes effect from tonight, the new room must be vacant and clean, and the old room goes to
housekeeping as dirty. Moving to a room of another type changes what is held; the agreed tariff stays.

## The folio

The **Guest folio** panel on the reservation lists every charge with date and who posted it.

**Room nights** are posted by the **night audit**: on the front desk, click **Night audit** → **Post tonight's
room charges**. It posts tonight's tariff (and extra beds) to every in-house folio for the business date. Each night
is posted at most once, so running it twice is harmless. Nights that were never posted are added automatically at
check-out, so a missed audit does not lose revenue, but the folio and the occupancy report are only up to date if the
audit runs every night.

The audit can run by itself. In the same **Night audit** dialog, under **Automatic night audit**, tick **Run it for
me every day**, set the time (IST) and press **Save** (needs `hotel.room.manage`). This is set per branch:

- A time from 12:00 onwards (for example 23:30) posts that day's night.
- A time before 12:00 (for example 02:00) posts the previous night, like a night-shift audit.

It runs once per night however many times it is checked, and pressing the button by hand as well is harmless. The
dialog lists the last few runs, whether each was automatic or by whom, how many nights were posted and any error.
Each audit also records how many rooms the hotel had that night (and how many were out of order), which the
occupancy report uses.

**Post charge** adds extras: minibar, laundry, food & beverage, extra bed or other. Pick the item from Products and
the quantity. The price is the product's price; changing it needs `catalog.price.edit` (unless the product has no
price). For a stocked item such as a minibar drink, the server refuses the charge if the branch store does not have
enough, counting what is already on other open folios. Stock leaves the store when the folio is invoiced, not when
the charge is posted.

**Post to room** (shown only if the restaurant module is on and you can see restaurant orders) moves an open
restaurant order onto the folio. Every item must have been sent to the kitchen first. The order closes on the
restaurant side, its table is freed, and it is invoiced with the stay.

**Void charge** (needs `hotel.folio.void`) takes a wrong charge off an open folio with a reason; the line stays
visible, struck through. After check-out a folio cannot be changed; raise a credit note on the invoice instead.

## Checking out and the GST invoice

Click **Check out** (front desk) or **Check out & bill** (reservation). You need `hotel.reservation.edit` and
`pos.sale.create`.

The dialog shows the invoice total with GST, the advance adjusted, and the amount **to collect**. Then:

1. Enter how the guest pays; you can split across cash, UPI, card and so on. If cash handed over is more than due,
   the change is shown.
2. Optionally enter a **Bill discount** (before GST) and the **Reason for discount**; the reason is required with
   a discount. The counter's discount rules apply: a discount above the cashier's limit needs a manager
   (`pos.discount.approve`). The discount and reason are written on the invoice notes and in the audit log.
3. If the advance is more than the bill, choose what happens to the rest: **Keep on account** (the credit stays on
   the guest's ledger for a later stay), or refund it in cash, by UPI or by bank transfer (refund needs
   `hotel.folio.refund`).
4. **Create invoice & check out**.

What the server does, in one transaction:

- Posts any room nights not yet posted, up to today. If the guest leaves early, only nights stayed are billed (a
  same-day check-in and check-out is billed one night), the departure date is moved to today, and the unused nights
  are released for sale.
- Raises **one GST sales invoice** to the guest: room nights at the same rate grouped into one line
  (e.g. *Room 204 · Deluxe Valley View — 3 nights (17 Dec – 19 Dec)*), extra beds likewise, and one line per
  extra. Room nights and extra beds are taxed by the GST slab table at each night's tariff (or the room type's
  rate if the table is empty); extras at their product's GST rate. Tariffs are before GST. Hotel invoices are always treated as
  intra-state (CGST + SGST), as the place of supply for accommodation is the hotel's location.
- Takes the advance off the invoice and allocates the advance receipts to it, oldest first.
- If anything is left unpaid, it becomes a credit sale on the guest's account. That needs the guest to have a
  credit limit with room for it, or a user with credit approval (`wholesale.credit.approve`); otherwise the
  check-out is refused. A bill fully covered by advance and payments never needs credit approval.
- Posts the invoice to the books and moves stocked minibar items out of the store, as any sale does.
- Refunds the unused advance if you chose a refund (it debits the guest's account and credits cash or bank).
- Sets the room to *Vacant · dirty* for housekeeping and links any restaurant orders to the invoice.

A retry after a network error returns the same invoice instead of billing twice. The **Invoice** button on the
reservation opens the invoice, where it can be printed like any other sale.

## Cancellations and no-shows

On a booked reservation, **Cancel / no-show** (needs `hotel.reservation.void`). Choose *Cancelled by guest* or
*No-show* (a no-show can only be marked from the arrival date) and give a reason. Optionally enter a **retention
charge (before GST)**: it is billed as a GST invoice on the room type's tariff product and settled from the
advance (billing it needs `pos.sale.create`). Any advance left is kept on the guest's account or refunded. All held
nights are released. There is no automatic cancellation policy; the desk decides the charge each time.

## Housekeeping

**Hotel → Housekeeping** shows every room as a card, grouped by floor, with its status, the guest in it and their
departure, any arrival due today (*clean first*), and who it is assigned to.

![Housekeeping board](screenshots/hotel-housekeeping.png)

Filters across the top narrow to dirty, clean, occupied or out-of-order rooms, or one housekeeper. **Today's
activity** on the right lists every room change today with who made it.

- Rooms turn **Vacant · dirty** on check-out (and when an in-house guest moves out of them).
- **Assign** gives a room to a staff member (needs `hotel.housekeeping.manage`). Only active staff of the room's
  branch (or staff not tied to any branch) can be chosen. The list shows employees whose department or designation
  mentions housekeeping, rooms, cleaning or laundry first.
- **Mark clean** (needs `hotel.housekeeping.edit`) makes the room sellable and clears the assignment. Only clean
  rooms can be checked into.
- **Out of order** and **Back in service** need `hotel.housekeeping.manage`; out of order needs a reason.
- An occupied room cannot be changed here; it changes on check-out.

## Occupancy & ADR

**Hotel → Occupancy & ADR** (needs `hotel.report.view`) reports on a date range, last 30 days by default.

![Occupancy and ADR](screenshots/hotel-reports.png)

- **Occupancy** — room nights sold ÷ rooms × nights.
- **ADR** (average daily rate) — room revenue ÷ room nights sold.
- **RevPAR** — room revenue ÷ rooms available.
- **Room revenue** — tariff actually posted, before GST. Extras and food are not room revenue.
- **Occupancy by night** and **By room type** break it down; **On the books — next 14 nights** shows rooms held by
  open reservations.

Figures come from room nights posted to folios, so nights not yet audited do not appear until the audit runs or
the guest checks out. "Rooms available" for a night is the room count the night audit recorded for it, less rooms
out of order that night. For nights with no audit record, today's room count is used (less today's out-of-order
rooms for today and future nights).

## Limits in this release

- The GST slab table ships with starting values only; keeping it in line with current GST notifications is the
  hotel's job (check with your tax adviser).
- The invoice always goes to the guest on the reservation; there is no separate "bill to company" or split folio.
- No rate plans, seasonal pricing, channel manager or online booking engine. OTA bookings are entered by hand.
- No Form C submission for foreign nationals (the registration card is a printout for the guest's signature).
- Early check-in requires changing the arrival date; there is no day-use or hourly booking.
- Nights before the automatic or manual night audit was first run have no recorded room count, so the occupancy
  report uses today's count for them. The report does not yet show which nights were recorded.
- Posting restaurant orders to a room needs the restaurant module, which the demo hotel does not have switched on.
