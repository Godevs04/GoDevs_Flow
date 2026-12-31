# GST step 1, rules with dates: acceptance report

1 January 2027 · branch `gst/1-rules-with-dates`, on top of request 38, contains request 39 · gaps L5 and L9

**Asked of the owner:** accept / do not accept.

## Why

- GST rates and limits stood in the program without dates. A change of law needed a new version, on the right night.
- A bill printed again showed today's GSTIN. A bill made *before* a shop registered even became a "Tax invoice".
- For the GST on a supplier's bill the program asked "are you registered today?", not "were you registered on the day of the bill?".

**No rate and no limit has changed.** The rules begin with exactly the values the program had.

## What is new

| For | New |
|---|---|
| TeamGoDevs | Console page **GST rules**: propose, approve with the number of the notification, take back until the day before it begins. Only super admins |
| Shop | When the GSTIN changes: *from which day*, or *the old one was a typing mistake*. Below it the list **GSTIN over time** |
| Every bill | Keeps the GSTIN it was made with, on every print. A credit note takes the one of its bill |
| Supplier's bill | Its date decides whether the GST is a credit, and which rule counts |
| Phone app | Takes the same rules with the sign-in. Rates approved for later arrive beforehand |

**Protection.** The database itself refuses to change an approved rule or a finished line of the GSTIN history. No business sees the history of another.

## Decisions taken

1. Only super admins approve, and never without a number of a notification or Act.
2. A GSTIN can change today at the latest, not in advance.
3. Two changes on one day: the first is taken as a mistake.
4. Bills from before this version did not store the GSTIN. They show today's, as before.
5. Items with a fixed rate keep it when the law changes that rate. Changing many items at once is still open (POS-10).
6. The 12% rate is no longer offered in clinic, salon, farm and hotel; an item that has it keeps it. It ended on 21 September 2025.
7. Days before 22 September 2025 use the rules of that day. Older rules were not looked up.

## Tests

| Set | Result |
|---|---|
| Server, whole suite | 1,072 passed, 0 failed, 3 skipped (two speed measurements and one that needs Redis; they run only on request) |
| Browser, whole suite on fresh data | 118 passed, 0 failed, 3 skipped (mail link and two payment tests need outside services) of 121 |
| Website units | 132 passed |
| Shared rules | 159 passed. The 17 worked cases of the [GST test plan](../../compliance/GST_REGRESSION_TEST_PLAN.md) (F1 to F11, D1 to D6) are now permanent |
| Phone app | 266 passed |
| Types, style, SQL copies, API description | clean |
| Looked at | Both new screens on the website, desktop size |

**One old test changed on purpose.** `bill-heading.test.ts` asked that an old bill turns into a "Tax invoice" once a GSTIN is entered. That was the mistake. It now asks that the old bill stays as it was and a new one says "Tax invoice".

**Not tested:** a real phone, a real change of law, the hosted server.

## Release

1. Verified backup of live.
2. Migration `20270104090000_gst_rules_and_registration`: two new tables and one new empty column. Nothing existing is changed.
3. Then merge. The server fills in the first rules when it starts. **It does not start without the migration.**

**Way back:** the earlier program works with the new tables; they are simply not used.
Merge, database step and publishing wait for the owner.
