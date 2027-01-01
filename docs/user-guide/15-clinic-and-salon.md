# Clinics, and salons & spas

> **Not a certified EMR.** The clinic module keeps patient registrations, appointments and consultation notes
> for running a practice. It is not a certified electronic medical record (EMR) system and has not been assessed
> against any health-records standard. Use it alongside whatever records your regulator requires.

## Clinics

Demo business: *Lotus Family Clinic*, R.S. Puram, Coimbatore. Two doctors (a general physician and a
paediatrician), a front desk and a small lab. All patients and clinical notes in the demo are made up.

| Who | Sign in as | Sees |
|---|---|---|
| Owner | `owner@lotusclinic.demo` | Everything, including clinical notes (the Owner role has every permission; each view is audited). |
| Receptionist | `reception@lotusclinic.demo` | Reception, patients, billing. **Not** clinical notes. |
| Doctor | `dr.meena@lotusclinic.demo`, `dr.arun@lotusclinic.demo` | Their queue, consultation records, patient clinical history. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

### Who can see clinical notes

Clinical notes (vitals, complaints, examination, diagnosis, prescription) need the separate permission
**Clinic → Consultation records → View** (`healthcare.record.view`). Among the built-in roles only *Doctor* has it,
apart from *Owner*, which has every permission. *Organisation admin*, *Branch manager* and *Clinic reception* do not;
granting it to another role is a deliberate choice in **Administration → Roles**.
Every time someone opens a consultation record, the audit log records who opened whose record
(**Administration → Audit log**, action `clinical_record.viewed`).

Reception sees only what it needs to bill: which tests or procedures the doctor ordered, by name.

### Patients

**Clinic → Patients → Register patient** asks for name, phone, sex, date of birth, blood group and known
allergies. Each patient gets a medical record number (`MRN-000001`, …) and is linked to a customer record for
billing. Children registered with a parent's phone number share that customer, so a family pays as one account.
Allergies show in red wherever the patient appears.

![Patients](screenshots/clinic-patients.png)

The patient page shows the visit history (with invoices). Doctors also see **Open clinical history**: every
finalised consultation with diagnosis, vitals and prescription. Opening it is audited.

### Doctors, schedules and fees

**Clinic → Doctors & fees**:

![Doctors and schedules](screenshots/clinic-setup.png)

- **Doctors & schedules** — a doctor is an employee (add them under **People → Employees** first) with a
  consultation fee, an optional follow-up fee and window (for example ₹200 if the patient returns within 7 days),
  a slot length, and weekly sessions such as Mon–Sat 09:30–13:00 and 17:00–20:00. Link the doctor's login so
  **Doctor's queue** opens on their own queue.
- **Tests & procedures** — the lab tests and procedures you bill, with price, GST rate and SAC.
- **Billing & GST** — the GST rate and SAC used for consultation fees. Whether consultations and clinic services
  attract GST depends on the service and who provides it; confirm the rate with your tax adviser before billing.
  The demo uses 0% with SAC 9993.

### Reception: booking and walk-ins

**Clinic → Reception** shows one lane per doctor with the day's slots.

![Reception](screenshots/clinic-reception.png)

1. Click a **Free** slot to book it for a patient. A slot can only be booked once; if two desks book the same slot
   at the same moment, the second is told it was just taken.
2. **Walk-in token** puts a patient straight into a doctor's queue with the next token number for that doctor
   and day.
3. Click a booking to **Mark arrived** (the patient gets a token), mark a **No-show**, or **Cancel booking**. A
   no-show or cancellation frees the slot.
4. **Ready to bill** lists finished consultations. Open one and **Bill**: the consultation fee (or the follow-up
   fee, worked out automatically), the tests the doctor ordered, and any extra service you add become one GST
   invoice. The fee can be waived. Retrying a bill after a network error does not bill twice.

Visit statuses: *Booked → Arrived → With doctor → Seen*, or *No-show* / *Cancelled*.

### Doctor's queue and consultation

**Clinic → Doctor's queue** lists waiting patients in token order, the patient with the doctor, appointments
still to come, and patients seen today. **Call in** opens the consultation screen:

![Doctor's queue](screenshots/clinic-queue.png)

- vitals (BP, pulse, SpO₂, temperature, respiratory rate, weight, height),
- presenting complaints, history, examination, diagnosis, notes and advice,
- prescription lines (free text, optionally linked to a catalogue product),
- tests and procedures to bill, and a follow-up date.

**Save draft** keeps working notes. **Complete consultation** makes the record final and sends the visit to
reception for billing. A final record is never edited; corrections are added as dated **addenda**.

### Reports

**Clinic → Clinic reports**: per doctor — appointments, walk-ins, patients seen, no-shows, bills and revenue; per
service — count, taxable value and amount billed. Revenue comes from the invoices issued for visits (voided
invoices are excluded).

![Clinic reports](screenshots/clinic-reports.png)

## Salons and spas

Demo business: *Mirror & Mane Unisex Salon*, Anna Nagar, Chennai — four stylists, a front desk and a retail shelf.
Sign in as `owner@mirrormane.demo` (everything) or `frontdesk@mirrormane.demo` (bookings, checkout, packages,
client history; not commissions).

### Service menu

**Salon → Service menu** — each service has a duration (which sets the booking length), a price including GST,
the SAC and GST rate, and optionally its own commission rate. Without one, the stylist's own commission rate
(set on the employee) applies.

**GST on beauty and wellness services.** Services with a SAC of group 99972 (hair, beauty, spa, massage, fitness, tattoo) are at
5% without input tax credit since 22 September 2025. The law leaves no choice of 18% with credit. Laundry, training courses and renting
out a chair are not in this group. Bottles sold to take home are goods with a rate of their own.

- A new service starts at the right rate for its SAC.
- If older services, packages or memberships carry another rate, a box above the list names them. **Nothing changes until you
  confirm.** Prices including GST stay the same, and bills already made never change.
- Choose the scheme **Regular, at a rate without credit** in Settings, so that the GST you pay is counted as cost. Ask your accountant first.

This works once TeamGoDevs has approved the rule. Until then a new service starts at 18%.

![Service menu](screenshots/salon-services.png)

### Stylist calendar

**Salon → Stylist calendar** shows one lane per stylist (employees marked as commission earners). Click a time
in a lane to book: choose the client (or type a new client's name and phone), the services and the stylist.
A stylist cannot be double-booked: an overlapping booking is refused with the clashing time. Click a booking to
mark the client **In chair**, a **No-show**, **Cancel** it, or **Check out**.

![Stylist calendar](screenshots/salon-calendar.png)

### Checkout

Checkout bills the visit's services and any retail products on one invoice:

- If the client has a prepaid package that covers a service, the session is used from the package and billed at
  zero (the drop-down shows how many sessions are left). You can switch a line back to *Pay*.
- If the client has an active membership, its discount is applied to services (and to products for plans that
  cover everything). This is the owner's policy, so the desk does not need a manager's approval for it.
- Retail products come out of stock. Each line can be credited to a stylist.

**Walk-in bill** does the same without a booking.

### Packages and memberships

**Salon → Packages & memberships**:

![Packages and memberships](screenshots/salon-packages.png)

- **Plans & prices** — define packages (for example *Glow facial pack — 5 classic facials*, valid 180 days) and
  memberships (for example *Gold — 15% off services and products for 365 days*).
- **Sell package / Sell membership** — invoices the package or membership to the client and starts it.
- **Packages sold** shows sessions used and left, validity and the sale invoice. A package that is used up is
  marked so and cannot be redeemed again.
- **Members** lists current (and, unticked, past) members.

### Client history

**Salon → Client history** — past services and products with stylist and invoice, favourite services, packages,
membership, upcoming bookings, and preferences (preferred stylist, hair and skin type, sensitivities, notes).
Sensitivities also show at checkout.

![Clients](screenshots/salon-clients.png)

### Commissions

**Salon → Commissions** works commission out from the invoices in the period: each service earns at its own rate
(else the stylist's rate) on its value before GST; a package session earns on its share of the package price;
returned items earn nothing. Expand a stylist to see the breakdown by service. Commission is reported, not paid
automatically — add it to the stylist's pay through payroll.

![Commissions](screenshots/salon-commissions.png)

## Limits in this version

- Clinic: no e-prescription, lab-report upload, insurance/TPA claims or vaccination schedule. Doctors work at one
  branch each.
- Salon: no online booking page, no gift cards, and commissions are not posted to payroll automatically.
- Packages and memberships cannot yet be refunded, cancelled or transferred from the screen; returning the sale
  invoice does not cancel the package.
