# GST: test plan

31 December 2026. For the developers. Rules: [register](GST_LEGAL_RESEARCH_REGISTER.md), dates: [effective dates](GST_EFFECTIVE_DATE_MATRIX.md).

**State.** The cases F1 to F11 and D1 to D6 were run on 31 December 2026 through today's calculation (`calculateDocument`): **all 17 gave the figure shown.** They are not yet written as permanent tests. **All other cases are planned and were not run**; most test functions that do not exist. A test for open law checks only our own chosen behaviour, not the law.

Amounts in rupees, before GST unless said otherwise.

## Q1. The limit of ₹2,500

| No. | Input | Expected | Run |
|---|---|---|---|
| F1 | One pair 2,499.99 | 5%, GST 125.00 | ✔ |
| F2 | 2,500.00 | 5%, GST 125.00 | ✔ |
| F3 | 2,500.01 | 18%, GST 450.00 | ✔ |
| F4 | Two pairs at 2,400 | 5%, GST 240.00. The pair counts, not the line | ✔ |
| F5 | 2,625.00 with GST | 5%, value 2,500.00 | ✔ |
| F6 | 2,625.01 with GST | 18% (our choice, D1), GST 400.42, **notice** | ✔ figure |
| F7 | 2,700 with GST | 18% (our choice), GST 411.86, notice | ✔ figure |
| F8 | 2,950.00 with GST | 18% (our choice), value 2,500.00, notice | ✔ figure |
| F9 | 2,951 with GST | 18%, value 2,500.84, GST 450.16, no notice | ✔ figure |
| F10 | MRP 3,000, sold at 2,400 | 5%, GST 120.00 | ✔ |
| F11 | Insoles (6406) at 500 | 18%, GST 90.00 | ✔ |
| F12 | Return today of a bill from before a change of rate | Rate of the bill | – |

## Q2. Discounts

| No. | Input | Expected | Run |
|---|---|---|---|
| D1 | 2,600, item discount 100 | 5%, GST 125.00 | ✔ |
| D2 | 2,600, item discount 99.99 | 18%, GST 450.00 | ✔ |
| D3 | 2,600 and 1,000, bill discount 360 | 2,340 and 900 at 5%, GST 162.00. **Later: question to the cashier** | ✔ figure |
| D4 | The same pairs, 260 on the first item | GST 167.00, no question | ✔ |
| D5 | 1,000 at 5%, 1,000 at 18%, bill discount 200 | 45.00 + 162.00 = 207.00 | ✔ |
| D6 | Three equal items, bill discount 100 | Shares add up to exactly 100.00 | ✔ |
| D7 | Return of one pair of D3 | Value 2,340, 5% | – |
| D8 | Question of D3 answered "no" | Bill goes on; the answer is recorded | – |

## Q3. Packing and delivery (after decision D3)

| No. | Input | Expected |
|---|---|---|
| C1 | Pair 2,400, packing 20 | 2,420 at 5% = 121.00 |
| C2 | Pair 2,450, delivery 100 | As decided: 127.50 or 459.00. Never silent |
| C3 | Online order, only 5% goods, delivery 100 | GST on delivery 5.00, today 18.00 |
| C4 | 1,000 at 5%, 1,000 at 18%, delivery 100 | Shared by value: 2.50 + 9.00 = 11.50 |
| C5 | Buyer's own carrier | Nothing on the bill |
| C6 | Tax-free goods, delivery 100 | No GST |
| C7 | Goods come back, delivery kept | Credit note without delivery |

## Q4, Q5. Discount after the sale

| No. | Input | Expected |
|---|---|---|
| P1 | 2,600 at 18%, 200 off, GST credit note | 200 + 36 = 236 |
| P2 | The same, commercial | 200, GST unchanged |
| P3 | Registered buyer, return of credit not confirmed | GST kind refused, commercial offered |
| P4 | After 30 November of the next financial year | GST kind refused |
| P5 | Annual return filed earlier | Refused from that day |
| P6 | Value after discount under 2,500 | Rate stays 18% |
| P7 | More than what is left of the bill | Refused |
| P8 | Discount over three bills | All three numbers on the note |
| P9 | Any | Stock unchanged |
| P10 | Sale 31 Oct 2026, note 1 Nov 2026 | Commercial offered first |
| P11 | Sale 1 Nov 2026 | GST kind possible |
| P12 | Old sale, agreement confirmed | GST kind possible, confirmation recorded |
| P13 | Any | Entries of the sale's month unchanged |

## Q6. Reverse charge

| No. | Input | Expected |
|---|---|---|
| R1 | Shop rent 20,000, landlord not registered, regular buyer | 3,600 to pay in cash, landlord gets 20,000 |
| R2 | Landlord registered | Normal GST, no reverse charge |
| R3 | Buyer under composition, 16 Jan 2025 | None |
| R4 | Rent dated 9 and 10 Oct 2024 | None, then yes |
| R5 | Dwelling, any landlord, registered buyer | 18% |
| **R6** | **Goods from an unregistered seller** | **Nothing** |
| R7 | Metal scrap, unregistered seller | 18% |
| R8 | Plastic waste on 31 Oct and 1 Nov 2026 | None, then 18% |
| R9 | Supplier status "unknown" | Asks. Decides nothing |
| R10 | Credit before the tax is paid | Refused |
| R11 | Paying from credit | Refused |
| R12 | Own invoice | Own number series; warning after 30 days |
| R13 | Transport agency that charges GST itself | None |
| R14 | Advocate 10,000 | 1,800 |
| R15 | Metal scrap, both registered | None; hint at 2% TDS |
| R16 | Shop rent of a restaurant at 5% | Tax due, credit refused, tax becomes cost |

## Q7. Law of 2027

| No. | Input | Expected |
|---|---|---|
| B1 | Switching on a "proposed" rule | Refused |
| B2 | Approval without number of the Act | Refused |
| B3 | Expired medicine destroyed 31 Mar and 1 Apr 2027, rule approved | Blocked, then free with proof |
| B4 | Restaurant meals for staff, 1 Apr 2027 | Still blocked |
| B5 | Gift; free sample, 1 Apr 2027 | Blocked; free |
| B6 | Assent never comes | Everything as before |

## Q8. Credit

| No. | Input | Expected |
|---|---|---|
| I1 | Purchase 1,000 + 180, not in GSTR-2B | Waiting 180; tax payable **unchanged** |
| I2 | Found in GSTR-2B, goods not received | Still waiting |
| I3 | Found, goods received, not confirmed | Still waiting |
| I4 | Confirmed and claimed for a month | 90 + 90 in that month, once |
| I5 | The same invoice twice in GSTR-2B | Matched once |
| I6 | GSTR-2B shows 170 | Difference shown; nothing by itself |
| I7 | Credit note of the supplier | Lowers waiting or claimed, by state |
| I8 | Food for staff | Cost, never waiting |
| I9 | Buyer not registered, or composition | Cost |
| I10 | Restaurant at 5% | Cost |
| I11 | The same buys from another restaurant, 1 Nov 2026, charged 5% | Can be credit |
| I12 | 180 days unpaid; half paid | Give back; half |
| I13 | Then paid | Can be claimed again, linked |
| I14 | Claiming back more than was given back | Refused |
| I15 | 1 December after the financial year | Lapsed, becomes cost |
| I16 | Goods lost | Credit lost, cost |
| I17 | Two people confirm at the same moment | Booked once |
| I18 | GSTR-2B file of another GSTIN | Refused |

## Q9. Correction

| No. | Input | Expected |
|---|---|---|
| H1 | 1,000 + 180, half sold, same year | Stock +90, cost +90, credit −180 |
| H2 | Nothing sold | Stock +180 |
| H3 | All sold | Cost +180 |
| H4 | Half sold in a closed year | Stock +90, prior period item +90. **Closed year unchanged** |
| H5 | Next sale after H1 | Cost per piece with GST |
| H6 | How much is left cannot be found | No proposal |
| H7 | The shop had a GSTIN on that day | Not listed |
| H8 | Correcting twice | Refused |
| H9 | Undo | Balances as before; both entries stay |
| H10 | Old purchase | Not one character changed |

## Opening balances

| No. | Input | Expected |
|---|---|---|
| O1 | Any import | Sales, purchases, GST, HSN list, profit: the same to the paisa |
| O2 | Lists | Equal to 1100, 2000, 1200 |
| O3 | GST credit of 5,000 | "Not checked"; tax payable unchanged |
| O4 | The same in a shop without GSTIN | Refused |
| O5 | Start on 1 October, "move to capital" | Not offered before the year is finished |
| O6 | Advance 1,180 for a repair, GST 180 already paid; later bill 2,360 | GST still due 180, not 360 |
| O7 | Advance for goods | GST on the full bill |
| O8 | Income account as opening balance | Refused |
| O9 | Undo after credit was confirmed | Refused, with reason |
| O10 | Locked period | Stops, nothing saved |
| O11 | First bill with an old number in the same series and year | Refused |

## For everything

| No. | Test |
|---|---|
| S1 | Every line of the date table: day before, day itself, day after, in India's time |
| S2 | No rate, limit or date of GST outside the rule table: a search over the program |
| S3 | A new rule changes no old bill, entry or report |
| S4 | Reprint shows GSTIN and rates of the day of sale |
| S5 | Debit = credit after any random order of steps |
| S6 | Website, phone app and server give the same figure |
| S7 | Composition: no GST on the bill, "bill of supply" |
| X1 | Two businesses of one owner: a choice in one does not appear in the other |
| X2 | Credit, series and GSTR-2B of one GSTIN cannot be reached from another |
| X3 | One regular and one unregistered business: the same purchase gives waiting here, cost there |

**The gate:** all earlier tests stay green, none is weakened or skipped. The [tests of stage 1](../competitive-audit/STAGE_1_GST_REGRESSION_TESTS.md) stay valid.
