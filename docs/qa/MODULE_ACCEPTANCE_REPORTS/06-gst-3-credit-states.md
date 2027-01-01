# GST step 3, GST on purchases as credit in states: acceptance report

1 January 2027 · branch `gst/3-credit-states` · tracker ACC-26 · [scope](../../product/GST_CREDIT_STATES_SCOPE.md), approved by the owner on 1 January

**Asked of the owner:** accept / do not accept. Merging, the database step on live and the release each need their own yes.

**Cannot be released yet:** the program has never read a real GSTR-2B file from the GST portal.

## What changes for a shop

| | Before | Now |
|---|---|---|
| GST of a new purchase | Lowers the GST to pay at once | **Waits**, until a person claims it |
| GSTR-2B | Not compared | The JSON file is read on the computer. Each purchase says: found, amount differs, no credit, not in GSTR-2B |
| Unpaid for more than 180 days | Nothing | Warning with the amount. A person gives it back, and claims it again after payment |
| Last day to claim | Nothing | Warning before; afterwards a person books the rest as a cost |
| Old purchases | – | **Not changed.** They count as before |

**Shops will notice this:** the estimated GST to pay is higher until they claim. That is right, and the pages say what still waits.

Where: **Money → GST on purchases** on the website and the phone, the page of a purchase, Money, and the GST summary. The file is read on the website only. Owner and accountant may claim; the plan makes no difference.

## Accepted when

| | Condition | Shown by |
|---|---|---|
| 1 | A new purchase changes the tax to pay by ₹0 | Server and browser tests |
| 2 | A claim counts once, also when two people press at once | Server test |
| 3 | Never more than waits, than GSTR-2B shows, or than was given back | Server tests, and a rule in the database itself |
| 4 | Old purchases give the same report, to the paisa | Copy of live, below |
| 5 | After each step the books balance and agree with the credits | Checked after the steps of the server tests, also with random steps |
| 6 | No business sees another's credit or files | Server tests on every new address |
| 7 | Nothing waits without a GSTIN, under composition, or at a rate without credit; goods for resale excepted | Server tests |
| 8 | Claiming needs its own right; cashiers do not have it | Server, website and phone tests |
| 9 | Website and phone show the same | Same server answers, and the same words from one shared file |
| 10 | The page says what the program does not decide | Seen on both sizes |

## Tests

| Set | Result |
|---|---|
| Server, whole suite | 1,125 passed, 0 failed, 3 skipped (two speed measurements and one that needs Redis) |
| Browser, whole suite, in three parts on three copies | 121 passed, 0 failed, 3 skipped (mail link and two payment tests need outside services) of 124 |
| Website units | 147 passed |
| Shared rules | 180 passed |
| Phone app | 273 passed |
| Types, style, SQL copies, API description | clean |

The 18 cases I1 to I18 of the [test plan](../../compliance/GST_REGRESSION_TEST_PLAN.md) are among the server tests. In the first browser run, one part had no website running, and two wholesale tests failed on a copy with data left from an earlier run. Those parts were repeated, the last one on fresh data.

**Looked at:** the website pages in the browser at 1280 × 900 and 390 × 844. **Not looked at:** the phone app on a phone or simulator. Its screens are covered by tests, and the app was bundled for Android.

## Trial on a copy of live

The verified backup of 1 January, 13:57, restored on this computer and brought to the present state of live. The copy was removed afterwards.

| Tried | Result |
|---|---|
| The step | Under a second. Row counts and sums of all other tables unchanged. Nothing filled in for old purchases |
| A fault in the middle | Everything taken back, nothing left behind |
| A busy table | Gave up after 5 seconds, structure unchanged |
| [Undo script](../../releases/undo-gst-credit-states.sql), before use | Structure exactly as the live program's own steps build it |
| Undo script, after use | Stops, deletes nothing |
| Same figures for old purchases | 18 of 20 businesses, 108 reports, 3,842 figures: **no difference**. Reports: GST, Money, balance sheet, profit and loss, trial balance, purchase register. Two businesses could not be compared: one is closed to sign-in, one is locked because its plan ended |
| The earlier program after the new one | Reads, adds, returns and cancels purchases, and the books balance. But it counts waiting GST as credit again, and takes a return from the wrong account |
| [List of entries to check](../../releases/check-gst-credit-after-older-version.sql) | Named exactly the three entries the earlier program had made wrong, and none of the new one's |

## Not covered

- **The real file.** Its form is known from two public samples. What the portal marks when it splits a file, and what its letters for "no credit" mean, is not known. An unknown form is refused, not guessed.
- Credit on expenses, reverse charge (step 4), interest, credit shared between taxed and tax-free sales, filing. The page and the guide say so.
- No accountant or GST professional has looked at this.

**This is no statement that GoDevsFlow is fully compliant with GST.** Other gaps of the [decision matrix](../../compliance/GST_PRODUCT_DECISION_MATRIX.md) are open.

## Release

1. A shop's real GSTR-2B file is read on a test system, and differences are corrected.
2. Fresh backup of live, restored and compared. Then the database step `20270106090000_gst_credit_states`. It only adds four tables and three types.
3. Merge. Render and Vercel publish by themselves.
4. On live, with the test business: a purchase waits, a claim counts, the claim is taken back.

**Way back:** before anybody bought anything, publish the earlier program; the tables may stay. After new purchases, correct forward. If the earlier program must run again, use the list above afterwards.
