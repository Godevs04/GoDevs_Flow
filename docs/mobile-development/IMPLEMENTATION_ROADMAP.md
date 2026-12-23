# Implementation roadmap

## This phase

| Step | Work | State |
|---|---|---|
| 1 | Audit and plan | Done |
| 2 | Correct the nine defects, tests first | Done |
| 3 | API additions: filters, sorting, barcode check, photo, receipt attachments | Done |
| 4 | Phone: item list, form, variants, packs, photo | Done |
| 5 | Phone: receiving with and without an order | Done |
| 6 | Web: photo, attachments on receipts, missing costs handled | Done |
| 7 | Full regression, simulator check, documents | Done. Results in [the test report](../mobile/07-TEST-EXECUTION-REPORT.md) |
| 8 | The owner's decisions of 23 December 2026 | Done. See [Owner's decisions, built](DECISIONS_IMPLEMENTED.md) |

Still open from this phase: product details from a barcode (no provider chosen), scanning with a real camera, and everything on Android.

### Order of work

```mermaid
flowchart LR
  D[Defects] --> M[Migration] --> A[API additions]
  A --> I[Phone items] --> R[Phone receiving]
  A --> W[Web parity]
  R --> T[Regression]
  W --> T
```

### Migration

`20261225090000_item_photo_receipt_files` adds three empty columns to items (repeat key, photo, photo type) and one kind of document. No data is changed or removed. `20261226090000_one_receipt_per_delivery` adds one setting and three columns that identify a supplier's bill, and fills them for existing receipts. No amount, date, stock or posting changes. A production run needs a verified backup and a rehearsed restore first.

## Next phases, not started

| Phase | Work | Waits for |
|---|---|---|
| 4 | Item import on the phone: choose a file, check, see problems, confirm | This phase |
| 5 | Printing: labels, warranty cards | Choice of printers to support |
| 6 | Purchase orders on the phone, returns to supplier, paying suppliers, adding suppliers | |
| 7 | Stock counts, batch and serial items in transfers and adjustments | |
| 8 | Users, roles, branches, settings, support | |
| Later | Trade-ins | The accountant's rules |
