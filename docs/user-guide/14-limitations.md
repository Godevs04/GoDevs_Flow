# Known limitations

This build is honest about what is not finished. None of these are hidden behind screens that pretend to work.

## Not yet built (kept as draft modules, invisible to customers)

Hotel, clinics, salon and spa (beyond appointments), automobile workshop (beyond job cards), construction,
education, logistics, real estate, agriculture, e-commerce storefront, projects and tasks, document management,
and the no-code form, workflow and dashboard builders.

## Blocked on external access

| Integration | State | Next step |
|---|---|---|
| Razorpay payments and refunds | Blocked — no test keys | Add Razorpay test-mode key ID and secret to `.env`; the adapter and webhook verification then need an end-to-end test |
| WhatsApp and email notifications | Blocked — no provider account | Choose a provider and add credentials |
| Silent printing to thermal printers | Partly built | The server already produces ESC/POS bytes for 58 mm and 80 mm receipts; sending them straight to a USB or network printer needs the optional local print connector. Browser printing works today |
| Weighing-scale hardware | Label barcodes work; direct scale link not built | Needs device model and protocol |

## Gaps in built modules

- Invoice numbers follow a fixed pattern (`INV/<branch>/<financial year>/<number>`); the prefix is not yet
  configurable.
- In the invoice designer, item columns can be shown or hidden but not reordered, and non-sales documents
  preview with sample sales data.
- Advances on job cards and tailoring jobs are noted on the job but not yet posted as receipts when taken;
  at delivery, include the advance in the payments so the invoice shows it as paid.
- Items cannot yet be flagged as non-returnable (for example cut strips or stitched garments); the return policy
  is printed in the invoice terms and enforced by staff.
- Recipes have no wastage percentage; record kitchen wastage as a stock adjustment.
- Employee documents are notes only; file attachments are not built.
- Serial-tracked items cannot yet be adjusted or transferred individually.
- Financial statement CSV files are generated in the browser.
- Running more than one API server needs a shared (Redis) rate-limit store first.
- Deployment files (Docker, Nginx, CI) are written but have not been run on this machine.
