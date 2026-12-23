# Service and repairs

Demo business: *Sakthi Electronics & Service*, Saibaba Colony showroom.

## Job cards

**Service desk → Job cards** is a board of every device or vehicle in the workshop, by stage: Received,
Diagnosed, Awaiting parts, In repair, Ready. Jobs past their promised time are outlined in red.

![Job cards](screenshots/electronics-jobs.png)

1. **New job card** — customer, device (brand, model, serial or registration number), the complaint, the
   promised time, priority and technician. If the customer pays something up front, enter **Advance received**
   and how it was paid. Press **Open job**.
2. If the serial number was sold by you, GoDevsFlow finds the original sale and shows whether the item is still
   **under warranty**.
3. Add **parts** (taken from stock) and **labour** lines as the work is done, and move the card between stages.
   A part's price comes from the item; changing it needs the price-edit permission.
4. **Deliver** — the dialog asks the server for the exact bill including GST, deducts any advance (shown as
   *Advance adjusted*), and you take payment for the rest. A GST invoice is issued and parts leave stock at that
   moment. Press **Deliver & create invoice**.

### Advances

An advance is a real receipt: it is posted to the customer's account the moment you take it, with its payment
method (cash, UPI, card or bank transfer) and any reference. Take it when you open the job, or later with
**Take advance** on an open job card. The job shows every receipt and what happened to it.

A cash advance goes into your open drawer at that branch and shows on the shift with the customer and the job. Giving an
advance back in cash needs an open shift.

At delivery the advance is adjusted on the invoice automatically. If the advance is more than the bill, choose
under **Advance left over after the bill** whether to keep the rest as the customer's credit or refund it.

### Cancelling a job

**Cancel job** (on a job that is not yet delivered) asks for a **reason**, which is kept on the job and in the
audit log. No parts or labour are billed. If there is an advance, choose to keep it as the customer's credit or
refund it by a payment method. Refunds need the refund permission; without it the money stays as credit.

### Printing

**Print** on a job card offers three documents:

- **Job card** — the workshop copy with the complaint, inspection and a sign-off;
- **Estimate** — priced lines with GST worked out as the invoice will be;
- **Token (80 mm)** — a small slip for the customer to bring back at pickup.

## Alteration and stitching jobs

Advances and cancellations on **Boutique → Alterations** work the same way:

- Enter **Advance received** when booking the job, or use the take-advance button on its card later. It is posted
  as a receipt and adjusted on the bill at **Deliver & bill**; any excess is kept as credit or refunded.
- A job can be cancelled from any open column, including **Ready for pickup**, with a reason and the same
  keep-or-refund choice for the advance.

## Warranty lookup

**Electronics → Warranty lookup** answers "is this still under warranty?" from a serial or IMEI number: the
original bill, the date of sale and the warranty end date.

![Warranty lookup](screenshots/electronics-warranty.png)

**Warranty card** prints the product, serial number, bill, customer and last day of the warranty on A4.

## Claims from suppliers

**Electronics → Supplier claims** follows a faulty unit you send back to the supplier or service centre. Start it from
the warranty lookup, a repair job or **New claim**. A claim moves from *Open* to *Sent to supplier*, then *Approved* or *Rejected*,
then *Closed* with how it ended: repaired, replaced, credit given or refused.

A claim is only a record. It changes no stock and no money: receive a replacement into stock yourself, and for a credit
make a **Return to supplier** on the goods receipt.

## Appointments

**Service desk → Appointments** books customers into time slots with a staff member, shows the day's calendar,
and bills the service when it is done — with the same exact-amount check as the billing counter.

![Appointments](screenshots/electronics-appointments.png)
