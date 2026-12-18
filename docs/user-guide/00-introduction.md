# GoDevsFlow — User Guide

**Product:** GoDevsFlow by TeamGoDevs · **Edition:** Phase 2–4 build, December 2026

This guide shows how a business runs its day on GoDevsFlow: opening the counter, billing, receiving stock,
running a kitchen, tracking tailoring and repair jobs, producing goods, paying staff and closing the books.
It is written for the people who use the software, not for developers. Every screenshot was captured from
the running application, using the synthetic demo businesses that ship with the development environment.

## Who this guide is for

| You are… | Start with |
|---|---|
| Owner or organisation admin setting up | [Getting started](01-getting-started.md), then [Administration](12-administration.md) |
| Cashier at a shop counter | [Billing counter](02-billing-counter.md) |
| Restaurant captain, cashier or chef | [Restaurant](03-restaurant.md) |
| Boutique / tailoring staff | [Boutique and alterations](04-boutique.md) |
| Store or inventory manager | [Stock](05-stock.md) and [Purchasing](06-purchasing.md) |
| Pharmacist | [Pharmacy](07-pharmacy.md) |
| Accountant | [Accounts](08-accounts.md) |
| Production manager | [Manufacturing](09-manufacturing.md) |
| Service desk / workshop | [Service and repairs](10-service-desk.md) |
| HR or payroll | [People and payroll](11-people-payroll.md) |
| TeamGoDevs platform operator | [Platform console](13-platform-console.md) |

## What a business can run on GoDevsFlow today

The measure of success is simple: can the business run its day here, with no spreadsheet and no second billing
system on the side? These are the daily jobs the current build covers end to end, each backed by server-side
rules and automated tests:

- **Every shop counter:** barcode or name search, weighed items, serial / IMEI items, customer-specific and
  wholesale prices, offers, GST worked out by the server (CGST + SGST or IGST by place of supply), split payments
  across cash, UPI, card and bank, credit sales within a customer's limit, held bills, receipts on 58 mm or 80 mm
  thermal rolls and A4 or A5 invoices, returns, credit notes, voids with a reason, and shift cash-up.
- **Restaurant:** floor plan, seating, KOTs routed to kitchen stations, a live kitchen display, takeaway and
  delivery tokens, moving and merging tables, split bills, and recipe-based ingredient deduction.
- **Boutique:** size and colour variants, alterations and tailoring jobs with saved measurements and advances.
- **Supermarket / grocery:** batch and expiry tracking, weighed produce, stock transfers between store and
  warehouse, cycle counts, reorder levels.
- **Pharmacy:** batch-wise FEFO billing (earliest expiry first, expired batches refused), prescription capture for
  Schedule H / H1 / X medicines, and an expiry watch-list.
- **Wholesale:** customer price tiers, credit limits, outstanding bills, receipts against invoices.
- **Manufacturing:** bills of materials with scrap, work orders, material issue, output with QC, costing to WIP.
- **Service / electronics:** job cards with warranty detection from the serial number sold, parts and labour,
  delivery with a GST invoice; appointments.
- **Accounts:** double-entry ledger posted automatically from every bill, receipt, purchase, payroll run and
  stock adjustment; manual journals; expenses; trial balance, profit and loss, balance sheet, cash flow and GST
  summary.
- **People:** employees, daily attendance, leave with approval, monthly payroll from CTC with configurable PF / ESI
  / PT / TDS rules, payslips, and payroll posted to the ledger.

What is *not* finished yet is listed honestly in [Known limitations](14-limitations.md). Modules that are not
released never appear in a customer's menu.

## Conventions

- **Bold** names are buttons, menu items or fields exactly as they appear on screen.
- Keyboard shortcuts are shown like <kbd>F9</kbd>.
- Money is always shown in rupees with paise. Every total you see on a saved document was calculated by the
  server; screens that show a figure before saving label it as an estimate.
