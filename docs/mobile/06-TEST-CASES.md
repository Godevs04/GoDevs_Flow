# 06 · Test cases

Run on 23 December 2026 against a disposable copy of the demo database. “Simulator” means iOS 27.0; nothing ran on a real phone. Numbers in Evidence are files in [evidence](evidence/). “API suite” is `apps/api/test`; “Jest” is `apps/mobile/test`.

| Status | Cases |
|---|---|
| Pass | 69 |
| Not run | 8 |
| Not supported | 7 |
| Partial | 5 |
| **Total** | **89** |

ITEM-001 to 018 and GRN-001 to 016 count as one case each.

## Sign-in

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| AUTH-001 | Valid login | owner@vastra.demo, right password | Enter both, press Sign in | Home opens with the user's business | As expected | Pass | 01; Jest |
| AUTH-002 | Invalid password | Wrong password | Sign in | Server message; stays signed out | “Email or password is incorrect” | Pass | Simulator; Jest |
| AUTH-003 | Expired access token | Expired token, valid refresh token | Send several requests | One refresh, then all succeed | As expected | Pass (automated) | Jest |
| AUTH-004 | Refresh success | Saved session | Close and reopen the app | Session restored, token replaced | As expected | Pass | Simulator; Jest; API |
| AUTH-005 | Refresh failure | User disabled on the server while signed in | Open a screen | Signed out, data cleared, reason shown | “Your session has ended” | Pass | 18; Jest |
| AUTH-006 | Logout | Signed in | Profile, Sign out, confirm | Sign-in screen; token revoked | As expected | Pass | Simulator; Jest; API |
| AUTH-007 | Suspended account | owner@coolcare.demo | Sign in | Reason shown, no access | “This organisation is suspended…” | Pass | 19; Jest |
| AUTH-020 to 022 | Note to confirm the email: sent, confirmed meanwhile, no mail service, too many | Test doubles for the server | `apps/mobile/test/suppliers.test.tsx` | Shown only while the session asks for it; refusals in the server's words | As expected | Pass (automated) | Jest |
| AUTH-008 | Biometric unlock | App lock on, simulated Face ID | Reopen; wrong face; right face | Locked until the right face; nothing sent before | 0 requests while locked; opens on a match | Pass (simulated Face ID) | 24, 25; Jest |

## Business and branch

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| TEN-001 | Business selection | One email in two businesses | Sign in | Asks which business | As expected | Pass (automated) | Jest |
| TEN-002 | Business switching | Late reply from the first business | Switch while a request is open | Late reply dropped | As expected | Pass (automated) | Jest |
| TEN-003 | Branch selection | Two branches | Choose one, reopen | Choice kept; dropped if access is removed | As expected | Pass (automated) | Jest |
| TEN-004 | Cache cleared on switch | Two businesses | Sign out, sign in to the other | No earlier data shown | As expected across five businesses | Pass | Simulator; Jest |
| TEN-005 | Cross-business access | Cashier of business A, sale id of business B | GET /sales/:id | Not found | 404 | Pass | Direct API call; API suite |

## Roles

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| RBAC-001 | Owner dashboard | Owner | Open Home and Work | All enabled modules | As expected | Pass | 01, 06 |
| RBAC-002 | Cashier restrictions | cashier@vastra.demo | Open Work and Profile | Only sales, customers, products, reports | As expected. Approvals tab was wrongly shown; fixed | Pass after fix | 02; Jest |
| RBAC-003 | Accountant permissions | accounts@annapoorna.demo | Read finance; try a sale and an adjustment | Reads allowed, writes refused | 200 for reads; 403 for both writes | Pass (API only) | Direct API call |
| RBAC-004 | Branch-level access | Cashier limited to T Nagar | Ask for the other branch's sales | No records | 0 records. That branch has no sales, so the server filter was also read in the code | Partial | Direct API call; API suite |
| RBAC-005 | Unauthorised action refused | Cashier | Refund, void, expense, adjustment by API; open Financial summary by link | 403; “No access” | As expected | Pass | 03; direct API calls |

## Home

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| DASH-001 | Real data | Demo business | Open Home | Figures from the server | As expected | Pass | 01 |
| DASH-002 | Empty dashboard | New business | Open Home | Clear empty state | — | Not run | — |
| DASH-003 | API unavailable | API cut off | Open a screen, restore, Try again | Message, then data | As expected (Suppliers screen) | Pass | 17 |
| DASH-004 | Date filter | — | — | — | The dashboard API has no date filter. Reports have one, and it works | Not supported | 09 |

## Sales

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| SALE-001 | Product search | “Pantoprazole”, “FrostLine” | Type in New sale | Match shown | As expected | Pass | 23 |
| SALE-002 | Barcode scan | Real camera and barcode | Scan | Item added | A simulator has no camera | Not run | — |
| SALE-003 | Add to cart | Any item | Tap it | Cart shows it | As expected | Pass | Simulator; Jest |
| SALE-004 | Change quantity | Item in cart | Plus and minus | Quantity changes | As expected | Pass | Simulator; Jest |
| SALE-005 | Discount limit | Cashier above the limit | Submit | Server refuses | Refused | Pass (API only) | API suite |
| SALE-006 | Submit invoice | Cash sale | Take payment | Saved with a number and server tax | As expected | Pass | 13 |
| SALE-007 | No duplicate | Double tap; same key sent twice | Submit | One invoice | One invoice. Also covers expenses, payments, adjustments, transfers and leave | Pass (automated) | Jest; API suite |
| SALE-008 | Payment success | Cash | Take payment | Paid | Paid | Pass | 13 |
| SALE-009 | Refused sale | Serial number at another location | Take payment | Reason shown, nothing billed, cart kept | As expected | Pass | Simulator; Jest |
| SALE-010 | Lost reply | Server saves, reply cut, app closed | Reopen, Check this sale | Same invoice, no second one | 3,721 invoices before and after the check | Pass | 29, 30; Jest |
| SALE-011 | Share invoice | Saved invoice | Share PDF | Share sheet with a PDF | INV-TNR-26-27-00262.pdf | Pass | 31 |
| SALE-012 | Refund permission | Cashier; pharmacy owner | Return an item | Cashier 403; owner gets a credit note | As expected | Pass | 14; direct API call |

## Stock

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| INV-001 | Availability | Any product | Open Stock and Product | Quantity by location | As expected | Pass | Simulator |
| INV-002 | Location choice | Two store locations | Pick a serial-numbered unit | Each unit's location shown | Was missing; fixed | Pass after fix | 26 |
| INV-003 | Transfer | Two locations | Send and receive | Stock moves | The screen crashed; fixed. Then 1 item sent and received: 8 to 7 and 0 to 1 | Pass after fix | 33; database |
| INV-004 | Goods receiving | Supplier bill | View receipt | Receipt shown | View only; receiving is done on the web | Partial | — |
| STK-010 to 015 | Transfers and corrections: send, receive, cancel, refusal, lost reply, sign and reason, roles, items with batches | Test doubles for the server | `apps/mobile/test/stock.test.tsx` | One rule per case, named in the file | As expected | Pass (automated) | Jest |
| INV-005 | Adjustment permission | Cashier | POST an adjustment | 403 | 403 | Pass | Direct API call |
| INV-006 | Expired batch | Sanjeevani Pharmacy | Open Batches and expiry | Expired items marked | Cough syrup marked Expired | Pass | 15 |

## Purchasing

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| PUR-001 | Order details | PO/GDN/26-27/00004 | Open it | Lines, totals, status | As expected | Pass | 34 |
| PUR-002 | Approve | Order above the limit, workflow through the accountant | Approve as owner, then as accountant | Owner told who must approve; accountant approves | As expected; database shows approved | Pass | 35, 36 |
| PUR-003 | Reject | Pending order | Reject with a reason | Returns to draft | Not run in the app | Pass (API only) | API suite |
| PUR-010 to 025 | Write and change orders: packs, amounts, field errors, lost reply, offline, change by someone else, roles, unfinished order, filling from What to reorder | Test doubles for the server | `apps/mobile/test/orders.test.tsx` | One rule per case, named in the file | As expected. Not run on a simulator or a phone | Pass (automated) | Jest; API suite for the repeat key |
| SUP-001 to 005 | Add and edit suppliers | Test doubles for the server | `apps/mobile/test/suppliers.test.tsx` | One rule per case, named in the file | As expected. Not run on a simulator or a phone | Pass (automated) | Jest |

## Money

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| ACC-001 | Record expense | ₹250.50, Rent, cash | Save | Saved once, in the list | EXP/26-27/00007, 25050 paise in the database | Pass | 11 |
| ACC-002 | Approve expense | — | — | — | The API posts expenses when saved; there is no approval | Not supported | — |
| ACC-003 | Invoice details | Saved invoice | Open | Items, tax, payment | As expected | Pass | 13 |
| ACC-004 | Financial summary | Owner | Open | Profit, cash and bank | As expected | Pass | 08 |
| SHIFT-001 | Open a cash shift | Owner, electronics demo | Counter 2, float ₹1,000, Open shift | Shift open, ₹1,000 expected | As expected | Pass | Simulator (Expo Go); Jest |
| SHIFT-002 | Counter in use | Colleague has Counter 1 open | Open Counter 1 | Refused | “Counter 1 is already open” | Pass | Simulator (Expo Go) |
| SHIFT-003 | Close with a difference | Shift open | Count ₹950 | Reason needed before closing | ₹50 short saved with the reason, checked in the database | Pass | Simulator (Expo Go); Jest |
| SHIFT-005 to 008 in Jest | Cash in and out, a lost reply, a refused close, a recount | Test doubles for the server | `apps/mobile/test/cash-shift.test.tsx` | One rule per case, named in the file | As expected | Pass (automated) | Jest |
| REP-010 | Own report dates | Test double for the calendar | `apps/mobile/test/suppliers.test.tsx` | Exact dates sent, never the wrong way round | As expected | Pass (automated) | Jest |
| PACK-001 | Choose a packet or a case | Owner, supermarket demo, Indiranagar | New sale, search “potato chips”, tap the item | Both sizes offered with their prices | Packet ₹50, case of 20 ₹960 | Pass | Simulator (Expo Go); Jest |
| PACK-002 | Packets and a case on one bill | As above | 3 packets and 1 case, pay cash | Two lines, ₹1,095 | Saved as INV/IND/26-27/00544 for ₹1,095 | Pass | Simulator (Expo Go); Jest; `e2e/offers.yaml` |
| OFFER-001 | Offer given by the server | “Any 3 for ₹135” running | Same bill | ₹15 off the packets, nothing off the case | As expected, shown at checkout and on the invoice | Pass | Simulator (Expo Go); Jest |
| IND-001 | Figures and reports of the trade | Electronics demo | Open Home and Reports | Brands, repairs and claims; trade reports first | As expected | Pass | Simulator (Expo Go); Jest |
| SALE-030 | Exchange | Paid bill | Return one item, take another | Difference collected once, also after a lost reply | As expected in Jest; screen opened but not submitted on the simulator | Partial | Simulator (Expo Go); Jest |
| CLM-001 | Supplier claim | Sold serial number | Start and close a claim | Result needed to close | As expected in Jest; screens opened but not submitted on the simulator | Partial | Simulator (Expo Go); Jest |

## People

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| HR-001 | Employee profile | Owner | Open an employee | List and details, no salary | As expected | Pass | 22, 37 |
| HR-002 | Attendance | Owner | Open Attendance, mark one person present | Saved and counted | Present count went from 6 to 7 | Pass | 10, 38 |
| HR-003 | Location refused | — | — | — | The API has no location attendance; the app never asks for location | Not supported | — |
| HR-004 | Leave request | Owner | Send a request | Pending request | Saved as pending in the database | Pass | 39 |
| HR-005 | Approve leave | Pending request | Approve | Approved, badge drops | As expected; database shows approved | Pass | 04, 05 |
| HR-006 | Payslip | — | — | — | No screen: the API has no “own payslip” permission, so it would show everyone's | Not supported | — |

## Notifications and files

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| NOT-001 | Register for push | — | — | — | No push service in the API | Not supported | — |
| NOT-002 | Receive push | — | — | — | No push service in the API | Not supported | — |
| NOT-003 | Open from a notification | In-app alert | Tap | Right screen | Link mapping tested; tap not run in the app | Pass (automated) | Jest |
| NOT-004 | Link without permission | Cashier | Open Financial summary | “No access” | As expected | Pass | 03 |
| FILE-001 | Open a document | Kongu Precision | Open Documents | File opens | List shown; opening a file not run | Partial | Simulator |
| FILE-002 | File without permission | Cashier | GET /documents | Refused | 403 | Pass | Direct API call; API suite |
| FILE-003 | Share | Invoice | Share PDF | Share sheet | As expected | Pass | 31 |

## Items

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| ITEM-001 to 018 | Forms, roles, filters, scan results, variants, photo rules | Test doubles for camera and library | `apps/mobile/test/items.test.tsx` | One rule per case, named in the file | As expected | Pass (automated) | Jest |
| ITEM-019 | Add an item with a barcode and photo | Nilgiri Fresh Mart, owner | Choose a picture, type a barcode with a wrong digit, correct it, save | Warning for the wrong digit; one item; picture without place or time | As expected. The stored picture was 1200 px, with no GPS or date | Pass | 41; `e2e/items.yaml` |
| ITEM-020 | Add colours to an item | Vastra Boutique, owner | Add Rose and Mint | Two items with their own barcodes; the first keeps its stock | As expected | Pass | 47 |
| ITEM-021 | Scan with a real camera | Real phone | Scan while adding an item | Code filled in | A simulator has no camera | Not run | — |

## Goods receiving

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| GRN-001 to 016 | Drafts, packs, batches, serials, roles, resend, cash question | Test doubles for the server | `apps/mobile/test/receiving.test.tsx` | One rule per case, named in the file | As expected | Pass (automated) | Jest |
| GRN-017 | Receive part of an order | Order for 20 sugar and 12 biscuits | Enter 8 sugar, and a batch for the biscuits; save | Stock +8 and +12; order stays open for 12 | As expected; the estimate equalled the saved total | Pass | 42, 43, 44 |
| GRN-018 | Receive without an order | Nilgiri Fresh Mart, owner | `e2e/receiving.yaml` | One receipt, stock +5 | As expected. The script ran from start to finish | Pass | Simulator |
| GRN-019 | Photo of the supplier's bill | Kongu Precision, with Documents | Choose a picture on the receipt | File kept with the receipt | As expected | Pass | 46 |
| GRN-020 | Reply lost while saving | The server saves, the reply is thrown away | Save, close the app, reopen, finish | One receipt | The same key was sent twice; one receipt, one stock entry | Pass | 45, 46 |
| GRN-021 | Unconfirmed receipt is announced | As GRN-020 | Open Home; sign out | Both mention it | Home said nothing at first; fixed. The fix was checked with Jest, not again on the simulator | Pass after fix | Jest |

## Network

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| NET-001 | Offline before sending | Offline | Submit a sale | Nothing sent or left pending | As expected | Pass (automated) | Jest |
| NET-002 | Cut during a request | Reply dropped | Submit a sale | Unconfirmed, only a check offered | As expected | Pass | 29, 30 |
| NET-003 | Server timeout | No reply for 40 s | Submit a sale | Treated as unconfirmed | Same code path as NET-002; a real 40 s wait was not run | Partial | Jest |
| NET-004 | No duplicate after a cut | As NET-002 | Check the sale | No second invoice | None created | Pass | 30 |

## Navigation

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| NAV-001 | Android back | Android phone | Back from each screen | Returns correctly | No Android build | Not run | — |
| NAV-002 | iOS back | iPhone | Back button | Returns correctly | Buttons work; edge swipe not run | Partial | Simulator |
| NAV-003 | Protected routes | Signed out | Open a link | Sign-in screen | Checked when a session ended | Pass | 18 |
| NAV-004 | Deep links | Known, unknown and hostile links | Open | Known open, others do nothing | As expected | Pass | Simulator; Jest |

## Display

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| UI-001 | Small Android | — | — | — | No Android build | Not run | — |
| UI-002 | Large Android | — | — | — | No Android build | Not run | — |
| UI-003 | iPhone | iPhone 17, iPhone SE, iPad | Tour the screens | No clipping | As expected | Pass (simulators) | 01–31 |
| UI-004 | Keyboard overlap | iPhone 17 and SE | Type in forms and New sale | Main button stays visible | The New sale cart bar was hidden by the keyboard; fixed and rechecked | Pass after fix | 11, 40 |
| UI-005 | Large text | iPhone SE, accessibility-large | Home, Sales, Finance, Expense | Readable, amounts whole | Amounts and Home shortcuts broke; both fixed | Pass after fix | 20, 21 |
| UI-006 | Long names and amounts | Demo data | Tour | Wrap or shrink | As expected | Pass | 08, 21 |
| UI-007 | Dark theme | — | — | — | The web product has no dark theme, so neither has the app | Not supported | — |

## Performance

| ID | Objective | Preconditions and data | Steps | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|---|---|
| PERF-001 | Large product list | Hundreds of products | Scroll | Smooth, paged | Paged in code; no large product list to test with | Not run | — |
| PERF-002 | Long transaction list | All invoices of one branch | Scroll to the end | Loads in pages | 9 pages of 30, 28 ms on average; memory did not grow | Pass (simulator) | 28 |
| PERF-003 | Repeated navigation | — | Open and close screens many times | No growth | Not measured | Not run | — |
| PERF-004 | Startup and memory | Release build, saved session | Start five times | Fast start | Data in 1.5 to 2.4 s; 306 MB at Home, 147 MB after scrolling | Pass (simulator) | 07 |
