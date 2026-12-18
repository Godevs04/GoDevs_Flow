# Service and repairs

Demo business: *Sakthi Electronics & Service*, Saibaba Colony showroom.

## Job cards

**Service desk → Job cards** is a board of every device or vehicle in the workshop, by stage: Received,
Diagnosed, Awaiting parts, In repair, Ready. Jobs past their promised time are outlined in red.

![Job cards](screenshots/electronics-jobs.png)

1. **New job card** — customer, device (brand, model, serial or registration number), the complaint, the
   promised time, priority and technician. Take an advance if required.
2. If the serial number was sold by you, GoDevsFlow finds the original sale and shows whether the item is still
   **under warranty**.
3. Add **parts** (taken from stock) and **labour** lines as the work is done, and move the card between stages.
4. **Deliver** — the dialog asks the server for the exact bill including GST, you take payment, and a GST
   invoice is issued. Parts leave stock at that moment. Include any advance taken at drop-off in the payments
   (see [Known limitations](14-limitations.md)).

## Warranty lookup

**Electronics → Warranty lookup** answers "is this still under warranty?" from a serial or IMEI number: the
original bill, the date of sale and the warranty end date.

![Warranty lookup](screenshots/electronics-warranty.png)

## Appointments

**Service desk → Appointments** books customers into time slots with a staff member, shows the day's calendar,
and bills the service when it is done — with the same exact-amount check as the billing counter.

![Appointments](screenshots/electronics-appointments.png)
