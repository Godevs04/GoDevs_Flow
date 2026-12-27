# Billing and trial audit

Date: 24 December 2026, corrected on 25 December. For the business owner.

## Result

- **Customers can pay their subscription online, through Razorpay only.** The software is built and passes its tests.
- **It has never been used with a real Razorpay account.** All tests used a stand-in on our own computer. No real money has moved.
- **It is switched off until you add your Razorpay keys.** Until then customers read "Online payment is not available yet". The free trial works without it.
- **A plan starts only when Razorpay itself tells our server that it has the money.** Neither the customer's browser nor our staff can say that an invoice is paid.
- **Not ready to take real money.** First: a Razorpay account, a test in test mode, then one real small payment. The steps are below.

## How it works now

| Step | What happens |
|---|---|
| Trial | 14 days. No card or bank details are asked for. It is not a paid plan |
| Choosing a plan | An invoice is made. The trial goes on until its last day |
| Paying | **Pay online** opens Razorpay's window: UPI, card or netbanking. The amount comes from our server |
| Money arrives | The plan starts that day, for a full month or year. The customer gets a mail |
| Bank is slow | The page says "on its way, do not pay again". The plan starts when the money arrives, also if the trial has ended |
| Payment fails | Nothing starts. The customer can try again at once. If they do not, one mail follows after about 15 minutes |
| Upgrade or add-on | Same way. It starts with its payment |
| Renewal | A new invoice for each period. **The customer has to pay it; nothing is taken by itself** |
| Not paid | Reminder on the screen, days of grace, then paid features pause. Data stays. Paying opens them again |
| Cancel | Ends with the paid period. Data stays |
| Refund | You make it in the Razorpay dashboard. It appears by itself, for the customer and for you. **Access does not end by itself** |
| Dispute (chargeback) | It appears under **Needs attention**, and the billing email gets a message at each step. You answer it in the Razorpay dashboard |

If a message from Razorpay gets lost, our server asks Razorpay by itself, first after five minutes, then less often for ten days.

### Money that cannot be used

A customer may pay an invoice that was cancelled or paid a moment before. The money is recorded and starts nothing. You see it in the console under **Billing → Online payments → Needs attention**, and the billing email gets a message. You refund it at Razorpay.

### What was taken away

- Customers can no longer report a bank transfer, and staff can no longer confirm one. Old ones stay in the history.
- Bank details are no longer shown on invoices or in the settings.
- An old reported transfer that is still open can only be closed.
- **This also applies to Enterprise contracts:** you still arrange them as before, but their invoice can only be paid online.

## What was tested

| Test | Result |
|---|---|
| Whole server test suite, with a stand-in for Razorpay | 676 passed, none failed, 2 skipped on purpose (all launch work together) |
| Of these, new tests for online payment | 43 passed |
| Website tests | 76 passed |
| Paying in a real browser, customer and staff side, with the stand-in | 2 passed |
| The database change on a new database, with old bank transfers in it | Worked; the old payments are unchanged |

The tests cover: a double click and several windows; the same message twenty times at once; browser, messages, regular check and staff at the same moment; messages in the wrong order; forged messages; wrong amount or currency; a cancelled, replaced or already paid invoice; late money after the trial and after a suspension; failed, then paid; part and full refunds; Razorpay not answering; and that one business cannot see or pay for another.

To be sure that the tests notice mistakes, seven protections were taken out one after the other. The tests failed each time.

## What was not tested

- A real Razorpay account, real keys, and real messages from Razorpay.
- Razorpay's own payment window. In the browser test three buttons took its place.
- Real mails. The mail text was tested without sending it.
- A real dispute. The handling was tested with invented messages.
- The phone app has no payment screen and no payment link. This was checked by reading its code.

## Setting it up

You need a verified Razorpay business account. The secrets belong on the API server only: never in the website, in a mail or in git.

### Test mode first, on a test server

1. In the Razorpay dashboard switch to **Test mode** and make API keys.
2. Set on the API server:

   | Setting | Value |
   |---|---|
   | `RAZORPAY_KEY_ID` | the key id, starting with `rzp_test_` |
   | `RAZORPAY_KEY_SECRET` | the key secret |
   | `RAZORPAY_WEBHOOK_SECRET` | a long random text that you make up |
   | `RAZORPAY_ALLOW_TEST_KEY` | `1`, only if the test server runs in production mode |

3. In the dashboard open **Accounts & Settings → Webhooks → Add New Webhook**. Address: your test server's address followed by `/api/v1/webhooks/razorpay`. Use the same secret, and an alert email that somebody reads. Choose these events:
   the 13 in [Switch on real payments](RAZORPAY_GO_LIVE.md).
4. Check that payments are **captured automatically** (Razorpay's capture setting). Without this the money goes back to the customer after some days.
5. Restart the API. The console must show "Razorpay runs in test mode" under **Billing → Online payments**.
6. Try: a payment, a failed payment, closing the window, a refund in part and in full. Look at each in the console.

### Live, after your approval

1. Do the same in **Live mode**, with new keys (`rzp_live_`), a new webhook secret and a new webhook.
2. The live webhook address is `https://api.godevsflow.com/api/v1/webhooks/razorpay`.
3. Leave `RAZORPAY_ALLOW_TEST_KEY` at `0`.
4. Fill in **Billing → Seller settings**: legal name, address, billing email, and the GSTIN. **Without GST registration leave the GSTIN empty and set the GST rate to 0**; the invoice is then not called a tax invoice. The server takes no real money and publishes no plan while the demo company stands there, while nothing was ever filled in, or while GST is charged without a GSTIN.
5. **Pay one real invoice yourself, then refund it.** Check the plan, the invoice, the mails, the console and your bank before customers pay.

**Test and live keys cannot be mixed up by accident.** The production server refuses a test key, because plans would start without money. Any other server refuses a live key, because it would take real money for a test.

If our server does not answer for 24 hours, Razorpay switches the webhook off and mails you. Switch it on again in the dashboard. Payments are still found by the regular check.

## Trial, sign-up and closing an account

Found by reading the code.

| Point | Finding |
|---|---|
| Trial length | Comes from the plan (14 days). It ends at that hour; there are no extra days |
| After the trial | Paid features pause. Signing in, the data and paying stay open |
| Reminder before the trial ends | On the screen, and a mail 3 days and 1 day before |
| Second trial | The same person can sign up again and get another trial |
| Renewal invoice | Shown in the app, with a mail when it is made and when it is overdue |
| Closing a business | The owner asks for it, has 30 days to change their mind, then the data is erased. Our tax invoices and payment records are kept |
| Subscription while closing | No new renewal invoice is made. The business works until it is erased. If the owner keeps it, billing goes on from the end of the paid period |
| Erasing | A person has to start it on the server after the 30 days. It does not run by itself |

### Email verification and password reset

Built on the server, the website and as a note in the phone app. Tested on the server and in a browser with a stand-in for the mail server. **No real mail was sent.**

| Point | How it works |
|---|---|
| Confirming the address | The owner gets a mail after registering. The link works for 3 days |
| Without confirming | The trial works all the same. A note in the app offers to send the mail again |
| Forgotten password | The link works once, for 1 hour. Afterwards all devices are signed out, and the person is told by mail |
| Unknown address | The answer is the same, so nobody can find out who is a customer |
| Too many requests | At most 3 mails an hour for each person |
| **No mail account on the server** | Registering works, nobody is asked to confirm, and **nobody can choose a new password alone** |

## Texts on the website

Corrected: the pages no longer speak of bank transfers, and the privacy page names Razorpay for subscription payments. As long as `ONLINE_PAYMENTS_LIVE` is off in the website, its pages say that paid plans are not open yet. The refund rules still need a legal check.

## Your decisions

| Question | Suggestion |
|---|---|
| Does access end after a full refund? | Decide for each case for now. The console asks you |
| Who makes refunds, and up to what amount? | One named person, in the Razorpay dashboard |
| May Enterprise customers pay by bank transfer? | Large companies often insist. It would need a small, separate step for super admins |
| Automatic yearly or monthly payment (card or UPI mandate)? | Not built, as you decided. Without it every renewal depends on the customer paying in time |
| Should closing a business also cancel its subscription? | Yes |
| May somebody have more than one free trial? | Allow it at first and watch it |
| What happens to old reported bank transfers? | Look through them once and close them, after giving back money that did arrive |

Sources for how Razorpay works: its documentation on [orders](https://razorpay.com/docs/api/orders/create/), [webhooks](https://razorpay.com/docs/webhooks/best-practices/) and [capture settings](https://razorpay.com/docs/payments/payments/capture-settings/), read on 24 December 2026.
