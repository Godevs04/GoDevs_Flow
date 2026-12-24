# Payment

GoDevsFlow's own subscription invoices are separate from the bills a customer's shop makes, in tables, numbering and screens.

| Part | State |
|---|---|
| Invoices with GST, credit, part periods, renewals | Working |
| Bank transfer and UPI: the customer enters a reference, TeamGoDevs checks the bank and confirms | Working. Only operators and super admins can confirm |
| A paid plan starts only after the payment is confirmed | Working |
| Plan by contract, with its reference, by a super admin | Working |
| Razorpay | **Not built.** Needs your verified business account |
| Payment webhooks | Not built; they come with Razorpay |
| Billing emails | Not built; they need the sending service |
| Refund through a provider | Not built. Credit on the account works |
| Apple and Google purchases | Not built. The app sells nothing |

## When Razorpay is added

1. The order and its amount come from the server, never from the browser.
2. A payment counts when Razorpay's signed webhook, or a check with Razorpay by the server, confirms it. The browser coming back proves nothing.
3. Each event is stored by its id and handled once. Activation is already safe to repeat.
4. Keys and the webhook secret live only on the server.

"Confirmed payment" today means that a member of TeamGoDevs has checked the bank account.
