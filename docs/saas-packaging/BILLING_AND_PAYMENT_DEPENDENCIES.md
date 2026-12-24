# Payment

GoDevsFlow's own subscription invoices are separate from the bills a customer's shop makes, in tables, numbering and screens.
How paying works, how it was tested and how to set it up: [Billing and trial audit](../launch/BILLING_AND_TRIAL_AUDIT.md).

| Part | State |
|---|---|
| Invoices with GST, credit, part periods, renewals | Working |
| A paid plan starts only after the payment is verified | Working |
| Online payment through Razorpay, with webhooks and a regular check | Built and tested with a stand-in. Needs your Razorpay account and a real test |
| Bank transfer and UPI reference, confirmed by hand | Removed. Old ones stay in the history |
| Plan by contract, with its reference, by a super admin | Working. Its invoice is paid online |
| Mails for paid, failed and refunded | Built. They need the mail account on the server |
| Refunds | Made by you in the Razorpay dashboard; recorded and shown here |
| Automatic card or UPI mandates | Not built: not approved |
| Apple and Google purchases | Not built. The app sells nothing |
