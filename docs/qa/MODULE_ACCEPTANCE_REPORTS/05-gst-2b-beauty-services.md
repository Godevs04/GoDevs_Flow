# GST step 2b, beauty and wellness services at 5%: acceptance report

1 January 2027 · branch `gst/2b-beauty-services`, on top of request 41 · asked for by the owner on 1 January

**Asked of the owner:** accept / do not accept.

## Why

GoDevsFlow starts every new salon service at 18%. Since 22 September 2025 the law wants **5% without credit** for beauty and physical well-being services. Salons that kept our start value charge too much GST.

**Law:** notification 15/2025-Central Tax (Rate) of 17 September 2025, serial number 35(i): services of **group 99972**, 2.5% + 2.5%, credit not taken. The [finance ministry's answers](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2167151) (questions 8 and 9) say there is no choice of 18% with credit.

## Which services

| Code | What | Rate |
|---|---|---|
| 999721, 999722, 999723, 999729 | Hair; cosmetic treatment, manicure; massage, spa, fitness; waxing, tattoo and others | **5% without credit** |
| 99971 | Laundry, dry cleaning | Not touched |
| 99973 | Funerals | Not touched |
| 99979 | Other personal services | Not touched |
| 999293 | Training, such as a beauty course | Not touched |
| Shampoo, creams sold over the counter | Goods, each with its own rate | Not touched |

**So not "everything under 9997".** The code of the service decides, not the trade of the shop.

## What is new

1. A GST rule "Beauty and wellness services" with its first day, 22 September 2025. It is **proposed, and does nothing** until a super admin approves it with the number of the notification.
2. After the approval, new services, packages and memberships of group 99972 start at 5%. Others start as before.
3. A notice on the salon's services page lists the services of this group with another rate. The shop chooses which ones to correct, and confirms. **Nothing is changed by itself.**
4. It reminds a shop on the scheme "Regular" that this rate allows no credit, and to ask its accountant about "Regular, at a rate without credit".

**Bills, credit notes and entries already made are never changed.** A credit note keeps the rate of its bill.

## Not decided here

| Point | State |
|---|---|
| GST charged too much since 22 September 2025 | A question for each salon and its accountant. The program corrects nothing backwards |
| Money for packages taken before 22 September 2025 | Official texts contradict each other. No rule built |
| Yoga classes, hair transplants, bridal make-up | Not clear which group. The shop chooses the code |
| States | The entry of a state was read only for Maharashtra |
| Gyms with credit | Recommended by the Council on 8 October 2026, not notified. Not built |

## Tests

| Set | Result |
|---|---|
| Server, whole suite | 1,091 passed, 0 failed, 3 skipped (two speed measurements and one that needs Redis) |
| Browser, whole suite on fresh data | 119 passed, 0 failed, 3 skipped (mail link and two payment tests need outside services) of 122 |
| Website units | 141 passed |
| Shared rules | 161 passed |
| Phone app | 268 passed |
| Types, style, SQL copies, API description | clean |
| Looked at | The notice on the services page, with the rule approved and three services at 18% |

**Not tested:** a real salon, the hosted server. The phone app has no salon screens, so nothing changes there.

## Release

1. After requests 40 and 41 are live.
2. **No migration.** Only the rules step of the database, which allows the new kind of rule. It runs in the same tool as a migration and needs its own yes.
3. Merge. Nothing changes for any salon yet.
4. A super admin approves the rule with "15/2025-Central Tax (Rate)". From then on it works.

**Way back:** the program before this one ignores the rule. To stop it without a release, a super admin adds a rule with a later date. Services corrected by a shop stay at 5%, which is the rate of the law.
