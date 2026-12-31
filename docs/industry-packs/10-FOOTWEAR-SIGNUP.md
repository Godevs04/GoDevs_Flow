# Footwear, phase 6: sign-up, and letting one trial shop in (31 December 2026)

When this was built, Footwear stayed closed to the public; the owner opened it for everybody on 31 December 2026, 12:52 IST. No database migration. No change to plans, prices, subscriptions, Dairy or existing businesses.

## Four questions for a shoe shop

Other trades have their own since [11-SIGNUP-QUESTIONS.md](11-SIGNUP-QUESTIONS.md), and the answers can be changed later. Each has an answer already, the one of the simplest shop, so nobody has to touch them.

| Question | Answers | What it sets up |
|---|---|---|
| You sell to | Customers in the shop; customers and dealers | With dealers, the module Wholesale is switched on. Otherwise it stays off and can be switched on later under Modules |
| Sizes are in | UK, US, EU, CM | The usual size system. Each style can have its own |
| Shops | One; more than one | One branch is made in both cases. With more than one, "Add your other shops" is among the first steps |
| Stock is kept | In the shop; also in a stock room | A second stock location, "Stock room", if the plan allows two |

The answers give no function that the plan lacks. The form says that what a shop can do for dealers depends on its plan: dealer price
lists and sales orders are not in the Growth plan on the live website today.

## An invitation for one business

**Staff console, Billing, Seller settings, "Invite one business to a closed trade".** A super admin enters the owner's email address and how many days
the link can be used (1 to 30). The link is shown once; no mail goes out, so it is sent by hand.

- It works only with that email address, only for that trade, and once.
- It opens the sign-up, nothing else: plan, price and trial days are those of any other business.
- It is signed by the server. A changed or ended link is refused with the reason. The address itself is not readable in the link.
- Making one is written to the staff history.
- It cannot be called back. It ends by itself; choose few days.

## Tests

| Tests | Result |
|---|---|
| Server, all | 868 passed, 3 skipped; 7 are new |
| Phone app, website, shared code | 245, 115 and 122 passed |
| Browser | 4 new tests passed, on computer and phone width; the other sign-up, staff and shop tests passed again |

## What is left before Footwear can be opened

The [trial in a real shop and on real phones](06-FOOTWEAR-PILOT.md), and then the owner's yes.
