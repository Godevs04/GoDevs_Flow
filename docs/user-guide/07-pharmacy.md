# Pharmacy

Demo business: *Sanjeevani Pharmacy*, Gandhipuram. GoDevsFlow supports a pharmacy's inventory and billing
workflow with configurable rules; it is not certified for any regulatory scheme, and each pharmacy remains
responsible for its own compliance.

## Medicines and batches

Medicines are products with a generic name, a schedule (OTC, G, H, H1 or X) and batch tracking. Every receipt
records the batch number, expiry date and MRP, so the same medicine can sit on the shelf in several batches.

## Billing: earliest expiry first

At the counter you scan or search the medicine as usual. The server picks the batch: it sells the batch that
expires first (FEFO) and refuses batches that have already expired, so an expired strip cannot be billed by
mistake. The invoice shows the batch and expiry for each line.

![Pharmacy billing counter](screenshots/pharmacy-pos.png)

## Prescriptions

If the bill contains a Schedule H, H1 or X medicine, the payment step asks for the **doctor's name** and the
**prescription number**. The sale cannot be completed without them; the details are stored on the invoice and
can be printed.

## Batches and expiry

**Pharmacy → Batches & expiry** is the list for pulling stock off the shelf in time. It shows:

- **Expired, still in stock** — to return to the distributor or write off;
- **Expiring within 30 days**;
- **Batches expiring in 90 days**, and any wider window you choose.

![Batches and expiry](screenshots/pharmacy-expiry.png)

Write expired stock off with an **Adjustment** (reason *Expiry*), or return it to the supplier from the goods
receipt it came in on.

## Returns

Your return policy (for example, no returns of cut strips or refrigerated items) prints on every bill from the
invoice terms. The server makes sure a returned quantity never exceeds what was sold on that bill and that only
roles with the refund permission can issue refunds; marking individual medicines as non-returnable is not built
yet (see [Known limitations](14-limitations.md)).

## Home

![Pharmacy home](screenshots/pharmacy-home.png)
