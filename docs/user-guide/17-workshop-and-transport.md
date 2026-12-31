# Car workshops and transport companies

This chapter covers two packs: the **automobile workshop** (vehicle register, job cards, estimates, parts and
service reminders) and **logistics** (consignment notes, trips, proof of delivery, trip expenses and freight
billing). Both end in an ordinary GST sales invoice, so payments, credit and the books work as described in
[Accounts](08-accounts.md).

## Automobile workshop

Demo business: *Velan Car Care*, Avinashi Road, Tiruppur — a multi-brand car service centre with five
technicians, about 35 vehicles in the register and a month of jobs.

| Who | Sign in as | Sees |
|---|---|---|
| Owner | `owner@velancarcare.demo` | Everything. |
| Service advisor | `advisor@velancarcare.demo` | Branch manager: vehicles, job cards, estimate approval, parts, status moves, delivery and billing, reminders. |
| Accounts & billing | `accounts@velancarcare.demo` | Cashier: billing counter and sales, plus viewing workshop jobs and estimates so the counter can take advances, deliver and bill jobs. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

Permissions for the key steps:

| Action | Permission |
|---|---|
| Add or edit vehicles | `automobile.vehicle.create` / `automobile.vehicle.edit` |
| Open a job card | `automobile.job.create` |
| Add parts and labour, issue parts, send or revise the estimate | `automobile.job.edit` |
| Record the customer's approval or rejection | `automobile.estimate.approve` |
| Move the job between stages, cancel it | `services.job.edit` (the Service desk permission) |
| Take an advance, deliver and bill | `pos.sale.create` |
| Refund an advance (on cancel or after delivery) | `pos.sale.refund` |
| Log reminder calls, change workshop defaults | `automobile.reminder.manage` |

Among the built-in roles *Branch manager* (plus Owner and Organisation admin) has all of these. *Store manager*
can open jobs, add parts and labour, record the customer's approval and move jobs between stages. *Cashier* can
open (view) workshop jobs and their estimates, take advances, and deliver and bill a job that is *Ready*, but
cannot create jobs or change parts and labour. *Sales executive* can add vehicles, open jobs and log reminder calls.

The vehicle register and the technician list are kept by branch: users limited to some branches see only the
vehicles and staff of their branches. Older records with no branch are visible to users with access to all
branches.

### Vehicle register

**Workshop → Vehicles** lists every vehicle with owner, odometer, last service, next service due, number of
visits, and any job open now. Search by registration number (spaces do not matter), make, model, owner, phone or
VIN.

![Vehicle register](screenshots/workshop-vehicles.png)

**Add vehicle**: registration number, make, model, variant, fuel, year, colour, VIN/chassis number, engine number,
odometer, insurer and insurance expiry, and the owner (pick a customer, or type a name and phone; an existing
customer with that phone is reused). A registration number can be in the register only once. The odometer can never
be set lower than the last reading.

Open a vehicle to see its **service history** (every job with complaints, work and invoice), **warranty running**
(parts and labour from delivered jobs whose months or kilometres have not run out), and **reminder calls**.

### Opening a job card

**Workshop → Workshop bays → New job card** (or **New job card** on a vehicle). The vehicle must already be in the
register. Enter:

- the **odometer** reading (required; it cannot be lower than the vehicle's last reading, and it updates the
  vehicle),
- fuel level, priority and **promised by** time,
- at least one **customer complaint**,
- the **inspection checklist** — each item marked OK, attention, replace or not applicable (the items come from
  the workshop defaults),
- technicians (up to six), and
- **Advance received** (optional) and how it was paid (**Advance paid by**: cash, UPI, card or bank transfer). Taking
  an advance needs `pos.sale.create`.

A vehicle can have only one open job at a time. Jobs are numbered from the branch's `JOB` series.

### Workshop bays

**Workshop → Workshop bays** is the board: one column per stage — *Received* (inspect & estimate), *Estimate*
(with the customer), *Awaiting parts*, *In repair* (on the bay) and *Ready* (call for pickup).

![Workshop bays](screenshots/workshop-board.png)

Each card shows the number plate, vehicle, owner, odometer, complaints, estimate status, parts still to issue,
promised time (red when past), amount and technicians. The header counts vehicles in the workshop, estimates
awaiting approval, jobs past their promised time and deliveries in the last 30 days; the chips filter by
technician with their current load.

### Estimate and customer approval

Open a job. Add **spare parts** from Products (priced at the product's sale price; serial-tracked items are
refused — sell those at the counter) and **labour** lines: description, hours, rate per hour (defaults to the
workshop labour rate), technician, and warranty months and km (default to the labour warranty). Tick **Warranty
claim** on a line to bill it at zero. The estimate shows the amount before GST and, alongside, the estimate with
GST worked out exactly as the invoice will.

1. **Send estimate to customer** (needs at least one part or labour line). The job moves to *Estimate*. **Share on
   WhatsApp** opens a WhatsApp message with the lines and total to the owner's phone.
2. **Record approval** or **Record rejection**: you must enter who decided and how (in person, phone, WhatsApp, SMS
   or email); a rejection also needs the reason. This needs `automobile.estimate.approve`.
3. **Revise estimate** reopens it as a new revision.

The server enforces: **no work before approval** — a job cannot move to *Awaiting parts*, *In repair* or *Ready*
unless the current estimate is approved. If you add work after approval and the amount goes **up**, the estimate
drops back to draft (logged as additional work) and must be approved again before more parts are issued or the
job is marked ready. A change that lowers the amount keeps the approval. Every send, approval, rejection and
revision is kept in the approval log with the amount.

### Parts from the stores

After approval, move the job to *Awaiting parts* or *In repair* and click **Issue** on each part line. The server
checks free stock at the branch and **reserves** the part for this job: from then on the billing counter, online
orders and any other sale cannot sell that unit, and the stock screen shows it as reserved rather than available.
**Return to stores** undoes an issue and releases the reservation. A part line can only be removed once it is back in stores, and parts cannot be added to a
*Ready* job (move it back to *In repair*).

Issuing does not move stock in the books. **Stock leaves when the job is invoiced**, at the same moment the
customer is charged and the reservation ends. A job cannot be marked *Ready* while any part line is not issued.

### Delivery and the GST invoice

When the job is *Ready*, **Deliver & bill** (needs `pos.sale.create`) shows the invoice total and takes payment,
split across methods if needed. **Deliver & create GST invoice** then, in one transaction:

- raises a GST sales invoice to the vehicle owner — one line per part (stock out of the branch store) and one per
  labour line. Labour without its own product is billed on the service item *Labour charges* (18 % GST, SAC 998714,
  created the first time it is needed; change the rate in **Products** if your adviser says so);
- bills warranty-claim lines at zero, named *(warranty replacement)* or *(under warranty)*;
- prints the job number, registration, model, odometer, any insurance claim number and the **warranty given** on
  parts and labour in the invoice notes;
- puts anything not paid on the customer's account (needs a credit limit with room, or credit approval);
- closes the job as *Delivered* and updates the vehicle: odometer, last service date, and the **next service due**
  — the date and km set on the job, or else today plus the service interval and the odometer plus the interval km.

### Advances

An advance is a real customer receipt with its payment method, posted to the books when it is taken. Take it in
the **New job card** form, or later with **Take advance** on the job (amount, **Paid by** and, for non-cash
payments, a reference). The job shows every advance taken.

At delivery the advance is **applied automatically**: the dialog shows *Advance adjusted* and only the rest is
collected. If the advance is more than the bill, choose under **Advance left over after the bill** whether to
**keep it as customer credit** or **refund** it by cash, UPI, card or bank transfer (refunds need
`pos.sale.refund`; without it the money stays as customer credit). A retried delivery returns the same invoice.

**Insurance claim** on the job records insurer, policy and claim numbers, surveyor, amount approved and claim
status. The invoice is still raised to the vehicle owner; the claim number is printed on it.

**Cancel job** (needs `services.job.edit`) is possible at any stage before delivery, including *In repair* and
*Ready*. A **Reason** is required and is recorded on the job and in the audit log. Parts issued to the job go back to
the stores and their reservation is released; no labour is billed. If an advance was taken, choose to keep it as
customer credit or refund it.

### Printing

**Print** on the job opens three documents, chosen with the tabs at the top:

- **Job card** (A4) — the vehicle, complaints, inspection, parts and labour, for the workshop and signatures;
- **Estimate** (A4) — the lines and amounts for the customer;
- **Token (80 mm)** — a small slip for the customer to collect the vehicle.

### Service reminders

**Workshop → Service reminders** lists vehicles due for service in the next 7, 30 or 60 days, overdue first.

![Service reminders](screenshots/workshop-reminders.png)

A vehicle is due **by date** (next service date in the window) or **by km**: the odometer is projected from the
vehicle's own readings (average km a day between its first and latest job, over at least 20 days). Vehicles with
one visit are tracked by date only. Vehicles already in the workshop are marked.

**Log call** records the channel (call, SMS, WhatsApp, email, visit), the outcome (booked a visit, call back
later, not reachable, declined, serviced elsewhere), a note and a follow-up date. The latest outcome shows on the
list and the vehicle. **Workshop defaults** sets the service interval (months and km), labour warranty and default
labour rate.

## Transport and logistics

Demo business: *Shevaroy Roadways*, Salem — six trucks, part-load bookings from Salem traders to Chennai,
Bengaluru, Coimbatore and other towns, a month of trips, PODs, expenses and freight invoices. Freight GST is set
to 5 % with SAC 996511.

| Who | Sign in as | Sees |
|---|---|---|
| Owner | `owner@shevaroyroadways.demo` | Everything, including freight tax settings. |
| Operations | `ops@shevaroyroadways.demo` | Branch manager: shipments, dispatch, trips, expenses, fleet, freight billing, reports. |
| Accounts | `accounts@shevaroyroadways.demo` | Accountant: shipments and trips (view), freight billing, trip expenses (view), reports. |

| Action | Permission |
|---|---|
| Book an LR / edit it before transit | `logistics.shipment.create` / `logistics.shipment.edit` |
| Cancel an LR | `logistics.shipment.void` |
| Plan a trip | `logistics.trip.create` |
| Load, dispatch, record delivery or failure, close or cancel a trip | `logistics.trip.edit` |
| Post a trip expense | `logistics.expense.create` |
| Add or edit vehicles and drivers | `logistics.fleet.manage` |
| Raise freight invoices | `logistics.freight.create` |
| Change freight GST settings | `logistics.freight.configure` (Owner and Organisation admin only) |
| Reports | `logistics.report.view` |

### Fleet and drivers

**Transport → Fleet & drivers**.

![Fleet and drivers](screenshots/logistics-fleet.png)

A **vehicle** has registration number (unique), type, make, model, payload capacity, ownership (own, attached,
hired) and owner name, odometer, and fitness, insurance and permit expiry dates — shown in red once expired and
amber within 30 days. A **driver** can be linked to an employee (name and phone then come from HR) or entered by
name, with licence number and expiry and a bata rate per day. Status (available, in maintenance/off duty,
inactive) cannot be changed while the vehicle or driver is on a trip.

Vehicles and drivers belong to a branch: they are created in the branch you are working in, and a trip can only use
a vehicle and driver of its own branch. Users limited to some branches see only their branches' fleet; older
vehicles and drivers with no branch are visible to users with access to all branches.

### Booking a shipment (LR)

**Transport → Shipments → Book shipment**.

![Shipments](screenshots/logistics-shipments.png)

Enter the **consignor** and **consignee** (an existing party, or a new name, phone, GSTIN and address, saved for
next time; a known phone reuses that customer), from and to, packages, packing, *said to contain*, actual weight
and **charged weight** (defaults to actual), declared value, the party's invoice number and e-way bill number,
expected delivery date, **freight before GST** (must be more than zero) and other charges.

**Freight terms** decide who pays:

- **Paid** — the consignor pays at booking.
- **To pay** — the consignee pays on delivery.
- **To be billed** — billed to an account later, usually monthly; the account defaults to the consignor.

**Book & issue LR** gives the LR number from the branch's `LR` series. An LR can be edited only while it is booked
or picked up and not invoiced. **Cancel LR** is allowed only for a booked, uninvoiced LR.

**Print LR** on an LR prints the lorry receipt (consignment note) on A4. Choose **All 3 copies** or a single
**Consignor**, **Consignee** or **Driver** copy with the tabs at the top.

![Lorry receipt](screenshots/prints-lorry-receipt.png)

The list filters by status (*Awaiting dispatch, In transit, Delivered, Failed & returned*, cancelled) and searches
by LR, party, place, party invoice, e-way bill or trip. Opening an LR shows its tracking history, trip and POD.

### Dispatch board and trips

**Transport → Dispatch board** has three columns: **Waiting for dispatch** (booked LRs grouped by destination,
with weight), **Loading** (planned trips) and **On the road** (dispatched trips with delivery progress and
expenses).

![Dispatch board](screenshots/logistics-dispatch.png)

1. Tick LRs (or *select all* for a destination) and **Plan trip**: vehicle, driver, from, to and planned
   departure. A vehicle in maintenance or inactive, or an inactive driver, is refused, and so is a vehicle or
   driver that belongs to another branch. LRs already on a trip or not booked are refused.
2. While the trip is *planned* you can add or remove LRs, or cancel the trip (only if it has no expenses).
3. **Dispatch**: enter the odometer at departure (not below the vehicle's last reading). The trip must carry at
   least one LR, and neither the vehicle nor the driver may be on another dispatched trip. All its LRs go to *In
   transit*; vehicle and driver are marked on trip.

**Dispatch checks.** The server refuses to dispatch when:

- the vehicle's fitness certificate, insurance or permit, or the driver's licence, has expired or expires before
  the trip date, or
- the load on the trip is more than the vehicle's payload capacity.

The dispatch dialog lists each problem. Renew the documents or reduce the load. A manager with the override
permission (`logistics.override.approve`, given to *Branch manager*) can still send the trip: enter the **Reason for
dispatching anyway** and press **Dispatch with override**. The reason, who approved it and the problems are kept on
the trip (shown at the top of the trip page) and in the audit log.

### Proof of delivery

On an in-transit LR, **Record delivery**: who received it (required), their phone, delivery time (not in the
future), packages received and remarks (note any short delivery). Or record a **failed** delivery with the reason;
a failed LR can be **Re-attempted** (back to booked, off its trip, ready for the next one) or **Marked returned**.

### Trip expenses and closing the trip

On the trip page, **Add expense**: type (fuel, toll & permit, driver bata, loading/unloading, repair on road,
other), amount paid, the GST included in it (claimable input tax, less than the amount), how it was paid, payee,
bill number and date. Each expense is posted to the books straight away: the expense account for its type (for
example *Vehicle fuel*, *Tolls & permits*, *Driver bata*) for the amount before GST, input GST for the tax, and
cash or bank for the payment. For a branch without a GSTIN the whole amount goes to the expense account.
A wrong expense is voided in **Money → Expenses**.

**Close trip** needs the odometer on return (not below departure) and every LR delivered, failed or returned.
Vehicle and driver become available again. The **driver bata** is posted automatically as a trip expense: the
driver's bata rate per day × the days on the road (at least one), less any bata already recorded on the trip by
hand. The trip page then shows the bata posted. The trip page shows freight on the trip, expenses, trip profit,
kilometres and load.

### Freight billing

**Transport → Freight billing** lists unbilled LRs by paying party, with count, delivered count and freight.

![Freight billing](screenshots/logistics-billing.png)

Pick a party, tick the LRs and **Create GST invoice** for one consolidated invoice, or use **Invoice freight** on
a single LR. Each LR becomes one invoice line (*LR …: Salem → Chennai, 40 pkg, 2,000 kg*) for freight plus other
charges, billed on the *Freight charges* service item at the GST rate and SAC in **Tax settings**. LRs must belong
to that party and one branch, and cannot be billed twice. Leave the payment at zero to put the invoice on the
party's account (needs a credit limit with room, or credit approval). LRs can be billed before delivery.

**Tax settings** (Owner or Organisation admin) set the freight GST rate and SAC. With **reverse charge** ticked,
freight is invoiced at 0 % and the note you write is printed on the invoice; the note is required. Which option
applies to your business is for your tax adviser; the software does not decide it.

Once invoiced, an LR's freight cannot be edited and the LR cannot be cancelled; raise a credit note on the invoice.

### Reports

**Transport → Logistics reports** for a date range: **shipments by status** (by booking date) with weight and
freight; **trip profitability** — freight before GST minus trip expenses posted (voided expenses excluded); and
**vehicle utilisation** — trips, kilometres, days on trip, utilisation % and average load. The reports cover the
branch you are working in.

![Logistics reports](screenshots/logistics-reports.png)

Trip profit is a contribution figure: driver salary, vehicle EMIs, insurance and depreciation are not included.

## Limits in this release

Workshop:

- An insurance claim is recorded for reference only: the invoice is raised to the owner in full; there is no
  split between insurer and customer.
- Serial-tracked parts cannot be added to a job; sell them at the counter with their serial number.
- No technician time clock, no labour-hour productivity report, no booking calendar for the workshop.

Logistics:

- E-way bill numbers are stored, not generated or validated.
- Hired and attached vehicles have no hire-charge or broker settlement.
