# Counting use

| Counted | Where it is counted | One use is identified by |
|---|---|---|
| API requests | API entrance, before the answer | Each accepted request |
| Workflow runs | When a workflow run is saved | The run |
| Emails, WhatsApp messages | When a message is handed to the provider | The message |
| Users, branches, stock locations, stored files | Not counted: read from the records at the moment of the check | |

- **Month.** Calendar month, Indian time. A setting per country is needed with the first customer outside India.
- **No double counting.** Each use is stored with its key; the same key again changes nothing. Whole numbers only.
- **Separation.** Every table is protected per business by the database itself (row-level security).
- **Corrections.** TeamGoDevs can add or subtract with a reason; both audit logs record it. The original events stay.
- **Warnings.** From 80 per cent the subscription page shows it as nearly full, and at 100 per cent as full.
- **Never in the way of the counter.** Billing does not depend on any allowance. Only API requests are refused above the amount.

**Not built:** charging for use above the allowance, warnings by email, and an automatic comparison of the counter with its events. The brief's "no duplicate charges" therefore has nothing to protect yet. Charging needs your price per unit.
