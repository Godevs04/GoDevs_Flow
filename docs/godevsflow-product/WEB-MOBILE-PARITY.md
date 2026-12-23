# Web and mobile parity

Added at the product owner's request: whatever is done on the web is done on mobile too.

## The rule

A feature is finished only when it works in **both** apps. Each feature falls in one class, agreed before work starts:

| Class | Meaning |
|---|---|
| **Same** | Same task, same result, screens suited to each device |
| **Adapted** | Same task by a phone method: camera, biometrics, share sheet |
| **Web only** | Agreed exception with a reason |

Matching means the same ability and rules, not the same layout.

## How it is kept

1. One API, one set of permissions, one entitlement summary. No rule lives in only one app.
2. API response types are generated once and used by both, replacing the hand-written mobile types.
3. Shared wording, validation, tax arithmetic and statuses come from `packages/shared`.
4. Every feature's checklist has a web and a mobile line for design, build, test and documentation.
5. A parity test compares the web's list of screens with the mobile list and fails when one has no match or agreed exception.
6. The API stays compatible with older phone versions, and can require an update when it must.

Store review means mobile can reach users later than web. The web may release first, but the feature stays "in progress" until the phone version is submitted.

## Where it stands today

| Area | Web | Mobile | Gap |
|---|---|---|---|
| Sign-in, session | Yes | Yes, with biometrics | Password reset, devices: missing on both |
| Home dashboard | Customisable | Fixed layout | Use the saved layout |
| POS and sales | Yes | Yes | Quotations, dispatch, held bills |
| Returns, share, print | Yes | Yes | |
| Cash shifts | Yes | Yes | |
| Packs and offers | Yes | Sell and show | Making them stays on the web |
| Change of industry | Yes | No | Proposed web only: rare, and read best on a large screen |
| Customers, suppliers | Yes | View, add customer, take customer payments | Add or edit supplier, pay supplier, edit customer, custom fields |
| Products | Full | Add, edit, variants, packs, photo | Import, labels |
| Stock | Full | View, adjust, transfer | Counts; batch and serial items in adjustments and transfers |
| Purchase orders | Full | View, approve | Create, edit |
| Goods received | Full | Receive with or without an order, photo of the bill | Return to supplier |
| Expenses | Full | Record, view | Void |
| Accounting | Full | Summary | Journals, ledgers, bank, assets |
| Reports | All, export | Main reports | Export |
| Employees, attendance, leave | Full | Most | Edit employee |
| Claims | Full | View, decide | Submit |
| Payroll, reviews, exits | Yes | No | All |
| Documents | Full | View, share; add photos to a receipt | Upload elsewhere |
| Approvals, notifications | Yes | Yes | Push notifications |
| Projects | Yes | No | All |
| Industry packs | All | Retail, supermarket, electronics | The others |
| Custom forms and fields | Yes | No | Fill forms, show fields |
| Users, roles, branches, settings | Yes | No | All |
| Modules, subscription | Yes | Status only | View; purchase is open decision 3 |
| Support access | Yes | No | All |
| Account deletion | Yes | Yes | |

Where mobile is ahead: it keeps an unsent goods receipt and its key on the phone, so a lost reply cannot create a second one.

## Catch-up plan

| ID | Work | Phase |
|---|---|---|
| MOB-1 | Shared generated API types, parity test, update prompt | P1 |
| MOB-2 | Held bills, purchase orders, supplier payments, claims, upload in Documents. Done: cash shifts, product create and edit, goods receipt | P1 |
| MOB-3 | Administration: users and invitations, roles, branches, settings, security, support | P1 |
| MOB-4 | Retail, supermarket and electronics screens | P1 |
| MOB-5 | Push notifications | P1 |
| MOB-6 | First Android build, real-phone testing, store release | P1 |
| MOB-7 | Quotations, dispatch, stock counts, batch and serial entry, payroll and own payslip, custom fields and forms | P2 |
| MOB-8 | Accounting screens, projects, exits, reviews | P2 |
| MOB-9 | Each later industry, together with its web release | P2 to P4 |

## Proposed web-only list (open decision 4)

| Item | Reason | Phone alternative |
|---|---|---|
| Public marketing pages | It is a website | Opens in the browser |
| TeamGoDevs console | Internal staff tool with wide access | Works in a phone browser |
| Drag-and-drop builders and print designer | Needs space and precision | Phone previews, publishes and rolls back |
| Large spreadsheet import and column matching | Files live on computers | Phone shows progress and errors; small contact import allowed |
| Developer keys and webhook setup | Security and use | View status, revoke |
| Barcode label sheets | Office printers | Single label by share or print |
| Buying a subscription in the iPhone app | Apple's rules | Depends on decision 3 |

Nothing else is excepted without asking.
