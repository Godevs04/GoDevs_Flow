# Moving between plans

| Situation | What happens |
|---|---|
| Trial | 14 days on the chosen plan, no payment. The plan can be changed during the trial. At the end, modules close and data stays |
| Subscribe | An invoice is issued and the trial goes on. **The plan starts when TeamGoDevs has confirmed the payment**, for a full month or year from that day |
| Move up | When the payment is confirmed. The invoice has the difference for the rest of the period; days of waiting come back as credit |
| Move down | At once, with credit for the rest of the period, after the checks below |
| Monthly to yearly | A new period starts when the payment is confirmed, less what is left of the old one |
| Another choice, or Withdraw, before paying | The unpaid invoice is voided, and credit used on it comes back. Not possible once a payment was reported |
| Paid, but the change no longer fits (more users than the plan allows, a renewal in between) | Nothing is forced. What was paid becomes credit, and where possible the change is worked out again |
| Payment of a **renewal** not received | Overdue after the due date, then 7 days of grace, then suspended. Nothing is deleted |
| Payment confirmed | Active again, and what was paid for starts |
| Any change, or coming back after a cancellation, while an invoice for the plan is unpaid | Refused: that invoice first. Only money that was paid is worth credit; a plan set by hand without an invoice is worth none |
| Move up on the last day of a period | Refused until the next period has begun. Otherwise a few paise would open the larger plan |
| A yearly plan is paid, but a renewal came in between and is unpaid | When the year starts, the renewal is voided and the year begins with the period it replaces. If it cannot start, the renewal stays due |
| Paid more than 7 days after the request | The days used on the old plan count: what was paid becomes credit and a new invoice asks for the rest |
| Something dropped, or added, between the request and the payment | Dropped: its part comes back as credit. Added: the change is worked out again |
| Unpaid request that holds credit, at a renewal | Withdrawn, so that the renewal can use the credit |
| Add-on or module order paid after a new period began | What was paid counts. The order waits for the rest; it never becomes a debt that could suspend the business |
| Order whose payment was reported | Cannot be cancelled until the payment is confirmed or rejected |
| Modules bought in the trial | The unused days come back as credit when the subscription starts |
| Add-ons the new plan brings | They end, with credit for the unused part. They are not on the new invoice |
| Add-ons marked for removal | They end when a new period starts or the cancellation takes effect |
| Cancel | At the end of the paid period |
| Enterprise, or any plan not on sale | A super admin starts it at once with the reference of the contract. The invoice is payable on terms |

## Before moving down

The customer sees what they gain and lose, and everything that is in the way:

| In the way | Reason |
|---|---|
| More users, branches or stock locations than the plan allows | The customer decides which to close |
| Open purchase orders, if the plan has none | They would disappear from view while goods are still coming |
| Approval workflows switched on, if the plan has none | An approval is a control. It must not vanish silently |
| Modules in use that the plan does not include | The customer switches them off or buys them |

The server refuses until these are cleared. It never closes, removes or deletes anything itself, and no role loses a permission in storage: moving up again brings everything back.

**The phone app** closes at the next request after a move to Starter. A sale already accepted by the server is safe. A sale still unconfirmed stays on that phone, and the screen says to look for it on the web.

## Changed plans and present customers

A subscription keeps a copy of its plan. Changing or archiving a plan takes nothing from present customers. "Give additions" in the console hands them only what was added.

**Not built:** refunds through a payment provider. See [open decisions](OPEN_DECISIONS.md).
