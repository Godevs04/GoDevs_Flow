# Boutique and alterations

Demo business: *Vastra Boutique*, T Nagar.

## Products with sizes and colours

**Stock → Products** lists the catalogue with price, stock and status. Filters narrow by category, brand or
tracking type.

![Products](screenshots/boutique-products.png)

Open a product to edit its details, prices (list, offer, wholesale tiers), GST rate and HSN code, and its
**variants** — any attribute you define, such as size, colour or fabric. Each variant has its own SKU, barcode
and stock.

![Product detail with variants](screenshots/boutique-product-detail.png)

**Stock → Categories** organises the catalogue; categories drive the quick-pick tabs on the billing counter and
category-wise reports.

![Categories](screenshots/boutique-categories.png)

To swap a size or colour, open the bill and press **Exchange** (see [Billing counter](02-billing-counter.md)). A new
boutique's menu says **Designs** instead of Products; see [Your trade](23-your-trade.md).

## Alterations and tailoring

**Boutique → Alterations** tracks every garment from the counter to pickup.

![Alterations board](screenshots/boutique-alterations.png)

1. **New job** — choose the customer, one or more garments with the work on each (alteration or stitching) and
   its charge, the tailor and the promised date. An **advance** taken here (or later with **Take advance**) is
   recorded as a real receipt with its payment method, on the customer's account.
2. Measurements entered on a job are saved on the customer and filled in automatically next time.
3. Move the card along as work progresses: **Start work** → **Mark ready**. **Rework** sends a finished garment
   back to the tailor.
4. **Deliver & bill** hands the garment over and issues a GST invoice for the work, one line per garment. The
   dialog asks the server for the exact amount, then takes payment like the billing counter; anything not
   collected goes on the customer's account. The advance is applied to the invoice automatically and the
   dialog shows what is still due; if the advance is more than the bill, keep the excess as credit or refund it.
   Work with no charge is simply marked delivered.
5. **Cancel** (up to Ready) needs a reason and asks whether to refund the advance or keep it as credit.

The charges you enter are what the customer pays, GST included. Tailoring work is billed on the service item
**Alteration & tailoring charges** (5 % GST, SAC 998821 by default); confirm the rate with your accountant and
change it in **Products** if needed.

Jobs past their promised date are flagged, and the search finds jobs by number, customer or phone.
