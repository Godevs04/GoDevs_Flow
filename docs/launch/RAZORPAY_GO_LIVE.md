# Switch on real payments

For the owner. Event names checked on 26 December 2026 in Razorpay's documentation: [payments](https://razorpay.com/docs/webhooks/payloads/payments/), [refunds](https://razorpay.com/docs/webhooks/payloads/refunds/), [disputes](https://razorpay.com/docs/webhooks/payloads/disputes/).

**Order matters.** Our server answers "not set up" until the keys are in Render, and Razorpay switches a webhook off after 24 hours of failures. So the keys come first, the webhook second.

## 1. Before

- Razorpay has approved the business account (live mode is open).
- The real legal name, address and billing email are in the console under **Billing → Seller settings**. GSTIN empty, GST 0. Without this the server refuses real payments.
- In Razorpay, payments are **captured automatically** (Accounts & Settings → Payment capture). Otherwise the money goes back to the customer.

## 2. Keys, in Render

Type them yourself under **Environment**, then deploy. Never send them in a chat or put them in the code.

| Name | Value |
|---|---|
| `RAZORPAY_KEY_ID` | Starts with `rzp_live_` |
| `RAZORPAY_KEY_SECRET` | Shown once when the key is made |
| `RAZORPAY_WEBHOOK_SECRET` | A long random text that you make up, not the webhook address. The same one goes into step 3 |

The console shows under **Billing → Online payments** whether something is still missing.

## 3. Webhook, in Razorpay

Switch to **Live mode**, then **Accounts & Settings → Webhooks → Add New Webhook**.

| Field | Value |
|---|---|
| Webhook URL | `https://api.godevsflow.com/api/v1/webhooks/razorpay` |
| Secret | The same text as `RAZORPAY_WEBHOOK_SECRET` |
| Alert email | An address you read every day |

**Active events: tick these 13 and nothing else.**

| Event | What our server does |
|---|---|
| `payment.authorized` | Shows the payment as on its way |
| `payment.captured` | The money is here: pays the invoice and starts the plan |
| `payment.failed` | Records it and tells the customer |
| `order.paid` | A second message about the same money. It is counted once |
| `refund.created` | Shows that a refund has started |
| `refund.processed` | Records it, tells the customer, asks staff about access |
| `refund.failed` | Records it |
| `payment.dispute.created` | Tells staff: answer it before the date |
| `payment.dispute.under_review` | Keeps it on the list |
| `payment.dispute.action_required` | Tells staff that better proof is needed |
| `payment.dispute.won` | Takes it off the list |
| `payment.dispute.lost` | Tells staff that the money is gone, and asks about access |
| `payment.dispute.closed` | Takes it off the list, unless it was lost |

Leave out subscription, invoice, payment link, settlement, downtime, `payment.pending` and `refund.speed_changed`: GoDevsFlow does not use them. An extra event does no harm; it is noted and ignored.

Test mode has its own keys and its own webhook.

## 4. One real payment and one real refund

1. Publish the plans, then register a small test business of your own.
2. Pay **Starter for one month** with your own UPI. Expect: the plan is active within a minute, an invoice without GST, and a mail.
3. In Razorpay, refund the whole payment.
4. Expect in the console under **Billing → Online payments → Needs attention**: the refund. Press **Open the business** and end the subscription, then **Mark as settled**.
5. In Razorpay, open the webhook and check that every message shows a success.

Only after this are real payments tested.

## Refunds and disputes

- **Refunds** are made in the Razorpay dashboard and appear here by themselves.
- **Disputes** are answered in the Razorpay dashboard, with proof, before the date shown there. Without an answer the money is lost.
- **Access is never ended by the software** after a refund or a lost dispute. A person decides, because a refund can also be goodwill.
