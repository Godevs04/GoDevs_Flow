# The phone app and plans

**The server decides.** A session remembers that it was opened in the phone app. Every request with it needs `mobile.access`. A call made by hand with that session is refused in the same way, and so is the live connection.

| Moment | What happens on Starter |
|---|---|
| Signing in | Works, and the app shows why it is closed |
| Any business request | Refused: `403 PLAN_REQUIRED` |
| Renewing the session | Works; the rule is checked again on the next request |
| Plan changes while the app is open | The app closes at the next request, without signing the person out |
| Back on Growth | "Check again" opens the app |

Three things stay possible: the account itself (sign in and out), the explanation, and **deleting the account**, which both stores require.

The closing screen names the benefit and the plan that includes it. It has **no price, no button to buy and no link to the website's payment pages**, on both platforms. See [subscription compliance](../release/13-SUBSCRIPTION-BILLING-COMPLIANCE.md).

"Plan and use" in the app's Profile shows the plan, limits and use, for reading only.

**What this cannot stop:** a program that pretends to be the web app gets what the web gives. It gains nothing: Starter includes the web.

**API keys and webhooks** are managed on the web only. They are set up once, at a desk, and a key shown on a phone is easily copied to the wrong place.
