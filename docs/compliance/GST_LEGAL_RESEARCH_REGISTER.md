# GST legal research register

Law as of **31 December 2026**. For the owner and the developers. It replaces the nine questions to an accountant.

**What this is not:** a certificate, or advice from a chartered accountant or lawyer. Nobody of that profession has read it. It does not say that GoDevsFlow is compliant.

## How to read it

| Word | Means |
|---|---|
| **Law** | We read it in the Act, the rules or a notification: on a government site, or as a copy of the official document (marked "copy") |
| **Official view** | A circular, FAQ or minutes of the GST Council. It explains the law, it is not the law |
| **Our reading** | Our own conclusion. Nobody official says it in these words |
| **Open** | No official text found |

Confidence is **High** when the law says it, **Medium** when it follows from official texts, **Low** when it is only our reading.

**The date of the transaction decides, not today's law.** All dates: [effective dates](GST_EFFECTIVE_DATE_MATRIX.md). What the program should do: [decisions](GST_PRODUCT_DECISION_MATRIX.md). What a professional must settle: [external review](EXTERNAL_REVIEW_REQUIRED.md).

## Answers in short

| # | Question | Answer | Confidence |
|---|---|---|---|
| 1 | Rate of shoes and clothes | 5% up to ₹2,500 a pair or piece, 18% above, by the price actually paid, before GST | High |
| 1 | Price with GST from ₹2,625.01 to ₹2,950 | **No rate fits. The law has a gap** | Open |
| 2 | Discount on the bill | Lowers the value when it is on the invoice. Sharing it over the items is not regulated | High / Low |
| 3 | Packing and delivery by the seller | Belong to the value of the goods and take their rate | Medium |
| 3 | Do they count towards ₹2,500? | More likely yes than no | Open |
| 4 | Discount after the sale | Since 1 November 2026: credit note, and the buyer gives back the credit. No earlier agreement needed. The first bill keeps its rate | High / Low for the rate |
| 5 | Sale before, credit note after 1 November 2026 | Two readings, no official word. Safe way: a credit note without GST | Open |
| 6 | Reverse charge | Only for listed goods and services. **Never for every purchase from an unregistered seller** | High |
| 7 | Amendment Bill 2026 | **Since 31 December 2026 an Act:** No. 26 of 2026. Most of it begins on 1 April 2027 | High |
| 8 | Purchase with GST not in GSTR-2B | **Not claimable yet.** Keep it as "waiting". Appearing in GSTR-2B is needed, but not enough | High |
| 9 | Old credit in a shop without a GSTIN | It never was credit, it is cost. Correct with a new entry, by case | High / Medium |

---

## Q1. Shoes and clothes: the ₹2,500 limit

**Scenario.** A shop sells a pair for ₹2,700, GST included. Which rate?

| | |
|---|---|
| **Law** | [Notification 9/2025-Integrated Tax (Rate)][n9i], and its central twin [9/2025-Central Tax (Rate)][n9c] (copy). [Section 15][s15], [rule 35][r35] |
| **In force** | 22 September 2025 |
| **State** | Notified and effective |

**Rates by the notification**

| Goods | 5% | 18% |
|---|---|---|
| Clothes, chapters 61 and 62 | "of sale value not exceeding Rs 2500 per piece" (Schedule I, 388, 389) | "exceeding Rs. 2500 per piece" (Schedule II, 197, 198) |
| Other made-up textiles, chapter 63, with exceptions (sacks 6305 32 and 33, worn clothing 6309) | The same limit (390) | (199) |
| Cotton quilts, 9404 | The same limit (493) | Above it: not traced by us |
| Footwear, chapter 64 | "not exceeding Rs.2500 per pair" (392) | Headings 6401 to 6405, **without any value** (202 to 206) |
| Parts of footwear, 6406 | – | At every price (207) |

**Analysis**
1. **"Sale value" is the price actually paid, not the MRP.** Official view for clothes: ["The sale value referred to in the said entries refers to the transaction value and not the retail sale price"][faq]. For footwear, the GST Council moved to the same basis in 2018 ([31st meeting, 14.29][m31]).
2. **It is the value before GST.** Our reading, but a strong one: section 15(1) makes the price of the supply the value, and 15(2)(a) adds taxes "other than" GST.
3. **₹2,500.00 exactly is 5%** ("not exceeding").
4. **The test is made again at every sale.** A wholesaler at ₹2,400 charges 5%, the shop at ₹2,900 charges 18%.
5. **Price with GST:** rule 35 takes the tax out of the price *at a known rate*. Here the rate depends on the value, and the value on the rate.

**The gap**

| Price with GST | Value at 5% | Value at 18% | Result |
|---:|---:|---:|---|
| ₹2,625.00 | ₹2,500.00 | ₹2,224.58 | 5% |
| ₹2,625.01 | ₹2,500.01 | ₹2,224.58 | **No rate fits** |
| ₹2,700.00 | ₹2,571.43 | ₹2,288.14 | **No rate fits** |
| ₹2,950.00 | ₹2,809.52 | ₹2,500.00 | **No rate fits** |
| ₹2,950.01 | ₹2,809.53 | ₹2,500.01 | 18% |

No notification, circular, FAQ or ruling on it was found. At ₹2,700 the difference is ₹283.29 of tax a pair: ₹411.86 against ₹128.57.

**Way out that needs no interpretation:** set the price before GST. ₹2,500 before GST is ₹2,625 to pay; ₹2,501 before GST is ₹2,951.18.

| | |
|---|---|
| **Recommended behaviour** | Keep 5% and 18% as they are. In the gap keep 18% for now, keep the notice, and show the two clean prices: ₹2,625 or less, or more than ₹2,950. **No change of rates in production** |
| **Database and books** | None now. Later: the limit and both rates as a rule with dates, not fixed in the program |
| **Tests** | F1 to F12 of the [test plan](GST_REGRESSION_TEST_PLAN.md) |
| **Confidence** | High for the rates and the limit. Medium for "before GST". None for the gap |
| **Unresolved** | The gap |
| **Professional needed** | **Yes**, for the gap |

**Mixed bills.** Two pairs at different values are two supplies, each with its own rate. They are not a "mixed supply": that needs [a single price for several things][s2]. A set sold for one price (shoes with a bag, not usually sold together) can be one, and then takes the highest rate ([section 8][s8]).

---

## Q2. Discount over several products

**Scenario.** Two pairs, ₹2,600 and ₹1,000 before GST. ₹360 off the bill.

| | |
|---|---|
| **Law** | [Section 15(3)(a)][s15] |
| **In force** | 1 July 2017 |

**Analysis**
1. **Before or at the sale:** the discount is not part of the value "if such discount has been duly recorded in the invoice". **Law.**
2. **Discount on one item** therefore lowers that item's value, and so can bring it to 5%. Follows from Q1, points 1 and 2.
3. **Discount on the whole bill:** the law does not say how to share it. **Open.** By value is the usual way, but we found no rule that prescribes it.
4. **So the rate must not be treated as settled when only the shared bill discount brings an item under ₹2,500.** This is our weakest point, and the program does it today.
5. After the sale: see Q4.

**Example**

| | Pair A | Pair B | GST |
|---|---:|---:|---:|
| Price before GST | 2,600.00 | 1,000.00 | |
| Share of ₹360 by value | −260.00 | −100.00 | |
| Value | 2,340.00 | 900.00 | |
| Today in the program: 5% and 5% | 117.00 | 45.00 | **162.00** |
| If the limit were judged before the bill discount: 18% and 5% | 421.20 | 45.00 | **466.20** |

| | |
|---|---|
| **Recommended behaviour** | Item discount: the rate follows, as today. Bill discount that alone carries an item across the limit: show it before the bill is made, and offer "give it as a discount on this item". The invoice then shows clearly what the pair cost. The user decides |
| **Database and books** | Store on the bill line which part of the discount came from the bill, and the rule used. Values and journals as today |
| **Tests** | D1 to D8 |
| **Confidence** | High for 1. Medium for 2. Low for 3 |
| **Professional needed** | **Yes**, for sharing and its effect on the limit |

---

## Q3. Packing, delivery and other charges

| | |
|---|---|
| **Law** | [Section 15(2)(c)][s15]; [section 2(30) and 2(74)][s2]; [section 8][s8] |
| **In force** | 1 July 2017 |

**Analysis**
1. The value includes "incidental expenses, including commission and packing, charged by the supplier" and "any amount charged for anything done by the supplier … at the time of, or before delivery". **Law.** So packing always counts, and delivery by the seller too. The second half is our reading; the word "freight" does not stand there.
2. **One supply:** the Act's own illustration says that goods packed and transported with insurance are a composite supply with the goods as principal supply. The rate is that of the goods. **Law.**
3. An official [FAQ on mining][mining] says the same for "delivered" contracts. If the buyer orders the carrier, transport is separate.
4. **Other direction:** [Circular 47/21/2018][c47] (copy), on servicing cars, taxes goods and services separately when their values are shown separately. A Kerala ruling did so in general. A Gujarat ruling says that a separate line does not change the composite supply. Rulings bind only the parties.
   Delivery sold as a service of its own is 18% ([15/2025][n15], entry 12, since 22 September 2025). That is what our online shop charges. The question is only whether the shop's own delivery is such a service.
5. **Do they count towards ₹2,500?** "Sale value" is the transaction value, and that includes these charges. This speaks for yes. **Open.**
6. One delivery charge for goods at 5% and 18%: how to share it is **open**.

**Example 1, delivery by the shop.** A pair at ₹2,450 before GST, ₹100 delivery.

| | Value | Rate | GST |
|---|---:|---|---:|
| Charge counts towards the limit | 2,550 | 18% | 459.00 |
| Charge follows the goods, limit judged without it | 2,550 | 5% | 127.50 |
| **Online shop today:** delivery at its own 18% | 2,450 + 100 | 5% and 18% | 140.50 |

**Example 2, independent carrier.** The buyer orders and pays the carrier. The shop's bill shows only the pair: ₹2,450 at 5% = ₹122.50. Transport is a matter between carrier and buyer, for whom reverse charge can apply (Q6). If the shop pays the carrier and charges the buyer, it is example 1.

| | |
|---|---|
| **Recommended behaviour** | A charge has a kind: "with the goods" or "own service". With the goods: rate of the goods; for several rates, shared by value. **Online shop: no longer 18% on delivery of 5% goods, once decided** |
| **Database and books** | A field for the kind of charge on the line and on the item "Shipping & handling". Income account 4100 as today |
| **Tests** | C1 to C7 |
| **Confidence** | High that packing counts. Medium for the rate of the goods. Low for the limit and for sharing |
| **Professional needed** | **Yes**, for points 5 and 6 |

---

## Q4. Discount after the sale

| | |
|---|---|
| **Law** | [Section 15(3)(b)][s15] and [section 34][s34], changed by Finance Act 2026, sections 153 and 154 |
| **Commencement** | [Notification 03/2026-Central Tax][n03] of 26 October 2026 (copy) |
| **In force** | **1 November 2026** |
| **State side** | Every state changes its own Act. Tamil Nadu: Act 23 of 2026, also from 1 November (secondary source). Other states not checked |

**What the law says now:** the discount is not part of the value "if for such discount, a credit note has been issued by the supplier and input tax credit as is attributable to such discount has been reversed by the recipient of the supply, in accordance with the provisions of section 34".

| | Until 31 October 2026 | Since 1 November 2026 |
|---|---|---|
| Agreement before or at the sale | Needed | Not needed |
| Link to invoices as a condition | Needed | Not needed. But [rule 53(1A)][r53] still wants the invoice numbers on the credit note |
| Credit note for a discount named in section 34(1) | No | Yes |
| Buyer gives back the credit | Needed | Needed |

**The tax office's own page of section 15 still prints the two old conditions under the new text.** They are gone: the Act replaced the whole clause.

**Conditions for lowering the seller's tax** ([section 34(2)][s34], since 1 October 2025)
- **Buyer registered:** the credit, if taken, was given back.
- **Buyer not registered:** the tax was not passed on to somebody else. Our reading: the shop pays back the GST too, not only the discount.
- **In time:** 30 November after the financial year of the sale, or the annual return if that is earlier.

**Two kinds of credit note**

| | GST credit note | Commercial credit note |
|---|---|---|
| Changes value and GST | Yes | **No** |
| Buyer gives back credit | Yes | No ([Circular 251/08/2025][c251]) |
| Allowed without the conditions of 15(3)(b) | No | Yes ([Circular 92/11/2019][c92], D(iii)) |

**Example.** A pair at ₹2,600 plus 18% = ₹3,068. A week later ₹200 off.

| | GST credit note | Commercial |
|---|---:|---:|
| Value less | 200.00 | 0 |
| GST less, at the first rate of 18% | 36.00 | 0 |
| Buyer gets | 236.00 | 200.00 |

**The first bill keeps 18%,** although ₹2,400 remain. No text was found that changes the rate afterwards. Our reading; it follows that the credit note uses the rate of the bill.

| | |
|---|---|
| **Recommended behaviour** | New document "discount after the sale" with the choice GST or commercial. GST only with the customer's confirmation about the credit, and in time. **The rate always comes from the first bill** |
| **Database and books** | Reason on the credit note, its kind, the confirmation with date. GST: debit sales 200 and output GST 36, credit the customer 236. Commercial: debit "discounts given" 200, credit the customer 200. No stock movement |
| **Tests** | P1 to P9 |
| **Confidence** | High for the conditions. Medium for the unregistered buyer. Low for "the rate never changes" |
| **Professional needed** | Yes, for the rate. Not needed to build the commercial kind |

---

## Q5. Sale before 1 November 2026, credit note after

**Scenario.** Sale in September 2026, discount and credit note in December 2026, no agreement before the sale.

**No official text decides it.** Checked: Notification 03/2026 (names only the date), sections 153 and 154 (no transition rule), the memorandum to the Budget, the papers of the 56th and the press release of the 57th Council meeting. The circulars of 2026 were checked by title only.

| | New rule | Old rule |
|---|---|---|
| Idea | What counts is when the discount is given | What counts is when the goods were sold |
| For it | Every condition of the new clause happens after the sale. Section 34(1) speaks of a discount that "is given" | Section 15 fixes the value of *that* sale. The change works from a date, and nothing says it reaches back. General Clauses Act, section 6 |
| Result here | GST credit note possible | **Not possible**, the agreement is missing |

[Section 14][s14] does not help: it is about a change of the *rate*.

| | |
|---|---|
| **Recommended behaviour** | Look at the **date of the first bill**. Sale before 1 November 2026: offer the commercial credit note. A GST credit note only if the user confirms that an agreement existed, as the old rule asks. This is right under both readings |
| **Example** | ₹200 off a September sale at 18%: the customer gets ₹200, GST stays. If the new rule applies, the shop gives up ₹36 of tax relief. If the old one applies, it has avoided a claim of ₹36 plus interest |
| **Database and books** | The rule needs the date of the first bill, which the credit note already has |
| **Tests** | P10 to P13 |
| **Last day** | Sale in September 2026: 30 November 2027, or the annual return if earlier |
| **Confidence** | None for either reading. High for the safe way |
| **Professional needed** | **Yes**, only if shops want the GST credit note here |

---

## Q6. Reverse charge

**Rule.** [Section 9(3)][s9]: for goods and services the Government lists. [Section 9(4)][s9]: for "a class of registered persons" and "specified categories". The old general rule for purchases from unregistered sellers ended on **1 February 2019**. The only list we found under 9(4) is for building promoters ([7/2019][n7]).

**So an ordinary purchase from an unregistered seller is not reverse charge.** The program must never assume it.

**Cases for our customers**

| Case | Seller | Buyer | Rate | Since | Source |
|---|---|---|---|---|---|
| **Rent of a shop, office, godown** | Not registered | Registered, **not** composition | 18% | 10 Oct 2024; composition out since 16 Jan 2025 | [9/2024][n09], [7/2025][n0725] |
| Rent of a dwelling to a registered person | Anybody | Registered. Composition is **not** excluded | 18% | 18 Jul 2022 | [5/2022][n0522] |
| **Goods transport agency** that did not choose to charge GST | Agency | Factory, society, registered person, company, partnership. The one who pays the freight | 5% | 1 Jul 2017; this form 18 Jul 2022 | [5/2022][n0522], [15/2025][n15] |
| **Advocate** | Advocate or firm | Any business above the registration limit of the year before | 18% | 1 Jul 2017 | 13/2017, entry 2 |
| **Security staff** | Anybody but a company | Registered, not composition | 18% | 1 Jan 2019 | [29/2018][n29] |
| **Metal scrap**, chapters 72 to 81 | Not registered | Registered | 18% | 10 Oct 2024 | [6/2024][n0624] |
| Used cooking oil, 1518 | Not registered | Registered | 5% | **1 Nov 2026** | [4/2026][n0426] |
| Plastic waste, 3915 | Not registered | Registered | 18% | **1 Nov 2026** | [4/2026][n0426] |
| Tyre waste, 4004 | Not registered | Registered | 5% for scrap, 18% for powder and granules | **1 Nov 2026** | [4/2026][n0426] |
| Electronic waste, 8549 | Not registered | Registered | 18% | **1 Nov 2026** | [4/2026][n0426] |
| Cashew in shell, tendu leaves, tobacco leaves, raw cotton | Farmer | Registered | 5% | 2017 | 4/2017 |
| Sponsoring | Anybody but a company | Company or partnership | 18% | Changed 16 Jan 2025 | [7/2025][n0725] |
| Company director, not as salary | Director | The company | 18% | 1 Jul 2017 | 13/2017, entry 6 |
| Car with driver and fuel, hired for a period | Not a company, and does not charge 18% | Company | 5% | Changed 1 Nov 2026 | [8/2026][n0826] |
| Rent from the municipality | Local authority | Registered | 18% | 2018 | 13/2017, entry 5A |
| Services from abroad: software, advertising | Abroad | Business here | By service | 1 Jul 2017 | IGST 10/2017 |

The rates of 18% for rent, advocates and security come from the base notification 11/2017 and a search of its changes, not from one official table.

**By trade**

| Trade | Look at |
|---|---|
| Retail, wholesale | Shop rent, transport, advocate, security staff |
| Pharmacy | The same. Rent is the most common |
| Restaurant | Rent; as a *seller* of used oil nothing, the buyer pays. Orders through Swiggy or Zomato are another rule: section 9(5), the platform pays, **not reverse charge** |
| Small factory | Metal and plastic scrap bought, raw cotton, cashew, transport |
| Workshop | Scrap and tyres when buying, rent |
| Building contractor | Transport, security staff, rent. **Cement only for promoters** |
| Transport business | As seller: its own choice to charge GST decides |
| Scrap dealer | All five kinds of waste. Between two registered dealers: 2% TDS above ₹2.5 lakh a contract ([section 51][s51]) |

**What follows for the buyer**

| Step | Rule |
|---|---|
| Own invoice, if the seller is not registered | [Section 31(3)(f)][s31]; within 30 days of receipt ([rule 47A][r47a], since 1 Nov 2024) |
| Payment voucher at every payment | Section 31(3)(g) |
| Pay the tax **in cash**, not from credit | [Section 49(4)][s49], [rule 85(4)][r85] |
| Credit only after paying | [Rule 36(1)(b)][r36], and only if [section 17(5)][s17] does not block it |
| When it falls due | Goods: earliest of receipt, payment, 31st day after the invoice. Services: another rule, 60 days |
| Registration | [Section 24(iii)][s24]: who must pay reverse charge must register, whatever the turnover |
| **E-invoice for the own invoice** | **From 1 January 2027** for businesses above ₹5 crore that already make e-invoices ([04/2026-Central Tax][n04]) |

**Example, shop rent.** Registered shop, landlord not registered, ₹20,000 a month. The landlord gets ₹20,000. The shop pays ₹3,600 (18%) in cash to the Government, writes its own invoice, and may take ₹3,600 as credit afterwards, if the shop serves taxable sales.

| | |
|---|---|
| **Recommended behaviour** | The user marks a purchase or expense and picks the case. The program checks seller, buyer and date and explains. **No automatic reverse charge from "no GSTIN".** Start with rent |
| **Database and books** | List of cases with dates. On entry: debit expense 20,000 and "reverse charge credit, not paid yet" 3,600; credit landlord 20,000 and "reverse charge payable" 3,600. On payment: debit payable, credit bank; then move the credit |
| **Tests** | R1 to R16 |
| **Confidence** | High for the list and the conditions. Medium for some rates, see above |
| **Unresolved** | Car hire from 22 Sep 2025 to 31 Oct 2026: the entry still said 6% when the rate was already 9%. Must a small unregistered firm register only because of one freight bill? By the text, yes |
| **Professional needed** | Yes, for these two. Not for rent |

---

## Q7. CGST (Amendment) Bill 2026, No. 163

> **New on 1 January 2027: it is law.** The President gave assent on 31 December 2026. [CGST (Amendment) Act, 26 of 2026](https://egazette.gov.in/WriteReadData/2026/279233.pdf) and [IGST (Amendment) Act, 27 of 2026](https://egazette.gov.in/WriteReadData/2026/279231.pdf). Most of the first begins on 1 April 2027, the second on 1 January 2027. They leave alone sections 10, 31, 32 and 34 of the CGST Act and 7, 8, 10 and 12 of the IGST Act. **The tables below were written from the Bill and are not yet compared with the Act line by line.** Nothing of it is built.

| Step | State | Source |
|---|---|---|
| Introduced in the Lok Sabha | 21 December 2026 | [Parliament's list][sansad] |
| Passed by the Lok Sabha | 24 December 2026 | The same |
| Returned by the Rajya Sabha (money bill) | 28 December 2026 | The same |
| Assent of the President | **Not found** | Field empty on 31 December |
| Number of the Act | **Not found** | Field empty |
| Gazette | **Not found** | Field empty. The Gazette's own search was not used |
| Notification of commencement | None needed: the Bill names its dates | Clause 1(2) |

**State of 31 December, before the assent was known.** Texts: [as introduced][bill] (copy), and compared with the version passed by the Lok Sabha: no change of substance.

**Dates in the Bill**

| Date | What |
|---|---|
| 1 April 2027 | Everything in the CGST Bill except clause 22 |
| 1 July 2017, backwards | Clause 22: one notice may cover several periods |
| 1 January 2027 | Parts of the sister **IGST Bill**, about exports and special zones. No effect on ordinary shops. Without assent they do not start |

**What it would change for GoDevsFlow**

| Topic | Proposed | For us |
|---|---|---|
| Food | **Food and beverages stay blocked.** Only "outdoor catering" is freed | Kind of expense must tell the two apart |
| Life and health insurance | Freed from the block | Expense category |
| Expired goods, section 17(5)(h) | Free only when destroyed "as per the requirement under a law … due to expiry of the shelf life" | Pharmacy: own reason. Ordinary spoilage, theft and loss stay blocked |
| Free samples | Freed. **Gifts stay blocked** | Two reasons instead of one |
| Change to or from a rate without credit (restaurants) | Credit on the stock when changing in, giving back when changing out | Needs the stock and its credit on a day |
| Late returns | No more filing after 30 November of the next year, or after the annual return | Reminders |
| Registration, cancellation | All returns first; the portal may cancel by itself | Notice only |
| Platforms, section 9(5) | Platform liable when both sides "are connected on" it | Restaurants with online orders |
| Refunds | All due returns first; more made by the portal | None now |
| Claims under ₹10,000 | No notice | None |
| Credit note, composition, credit when the supplier did not pay | **Not in the Bill** | None |

**Plan with dates**

| When | What |
|---|---|
| Before 1 April 2027, weekly | Look for the assent and the Gazette |
| After assent | Compare the Act's text with this table. Then write the rules, switched off, with the date 1 April 2027 |
| 1 April 2027 | They begin by the date of the transaction, not by a new version |
| State law | The states must follow for their half. Check Tamil Nadu first |

| | |
|---|---|
| **Example** | A pharmacy destroys expired medicine on 20 March 2027, purchase GST ₹600. Blocked today, also when the Act comes: the date decides. On 5 April 2027, with proof of a legal duty: free, if the Bill has become law |
| **Database and books** | Reasons for write-off with dates; proof attached. No change now |
| **Tests** | B1 to B6 |
| **Confidence** | High for the state and the texts |
| **Professional needed** | Not for the state. Yes for "requirement under a law" before pharmacies use it |

---

## Q8. Purchase with GST that is not in GSTR-2B

**Scenario.** A registered shop buys goods for ₹1,000 plus ₹180. The invoice is there, the goods too. The supplier has not reported the invoice, so it is not in the shop's GSTR-2B.

**Answer: not claimable yet.** An invoice with GST on it is not enough.

**All of this is needed before credit may be taken** ([section 16][s16], in its present form since 1 October 2022)

| Condition | Source | Can the program know it? |
|---|---|---|
| Buyer registered, and not under composition | 16(1), 10(4) | Yes, if we store it |
| Used for the business | 16(1), 17(1) | The user says so |
| Invoice in hand | 16(2)(a) | Yes |
| **Reported by the supplier and shown in GSTR-2B** | 16(2)(aa); [rule 36(4)][r36], since 1 Jan 2022 | Only by comparing with GSTR-2B |
| Not marked as restricted there | 16(2)(ba) | The same |
| Goods or service received; for deliveries in parts, the last part | 16(2)(b) | Yes |
| Supplier paid the tax | 16(2)(c) | **No**, only later |
| Buyer filed the return | 16(2)(d) | The user says so |
| Not blocked: car, food, gifts, lost goods and others | [17(5)][s17] | By expense kind |
| Not for tax-free sales | 17(2), rules 42, 43 | In part |
| **Own sales not at a rate "without credit"** | Rate notifications, below | Yes, by trade and rate |
| In time: 30 November after the financial year, or the annual return if earlier | 16(4) | Yes |

**And after taking it, it can be lost again**

| Event | What happens | Comes back? |
|---|---|---|
| Supplier not paid within 180 days of the invoice | Give back, with interest ([rule 37][r37]) | Yes, when paid |
| Supplier filed no GSTR-3B by 30 September after the year | Give back by 30 November (rule 37A) | Yes, when he files |
| Goods lost, destroyed, given away | Give back, 17(5)(h) | No |

**The Supreme Court left condition 16(2)(c) in force** on 24 July 2026 ([order in Bhandari Scrap Traders][bhandari], copy): the buyer bears the risk that the supplier does not pay. A petition about an opposite ruling from Tripura is still pending.

**Rates that exclude credit.** Whoever sells at these rates may take none for them:

| Sale | Since | Source |
|---|---|---|
| Restaurant outside "specified premises", 5% | 1 Oct 2019 | [20/2019][n20] |
| Hotel room in the 5% class | 22 Sep 2025 | [15/2025][n15] |
| Beauty and physical well-being, 5% | 22 Sep 2025 | [15/2025][n15] |
| Exception: the same service bought from another such business, limited to 5% | **1 Nov 2026** | [6/2026][n0626], read for hotels, restaurants and catering |

**Invoice Management System.** On the portal the buyer can accept, reject or keep an invoice waiting. **Doing nothing counts as accepting.** The 57th Council (8 October 2026) [recommended][c57] rules that fix the return to GSTR-2B from the return for April 2027. A recommendation, not law. Blogs that call this mandatory already contradict the tax office's own [consultation paper][consult] (copy).

**Being in GSTR-2B is not enough either.** The program must not move an amount to "claimable" only because it appears there.

### The state `GST_CREDIT_WAITING`

**Recommended.** No rule names such an account, none forbids it. [Rule 56(4)][r56] wants input tax and *claimed* credit kept as separate details. The annual form [GSTR-9C][f9c] (edition of 2021), tables 12B and 12C, expects credit that is booked but not claimed yet.

| State | Means | Account | Counts against tax payable? |
|---|---|---|---|
| `COST` | GST is part of the price: buyer not registered, composition, blocked, or rate without credit | Stock or expense | No |
| `GST_CREDIT_WAITING` | Could be credit, not compared yet or not found | 1305, new | **No** |
| `ELIGIBLE` | Every condition above checked and confirmed by a person | 1305 | No, shown as "can be claimed" |
| `AVAILED` | Claimed in a named return | 1301 to 1304 | **Yes** |
| `REVERSED_TEMPORARY` | Given back, can return | New account | No |
| `REVERSED_PERMANENT` | Lost | Stock, cost or expense | No |
| `RECLAIMED` | Claimed again, with link to the reversal | 1301 to 1304 | Yes |
| `LAPSED` | Too late | Stock, cost or expense | No |

**Example**

| Step | Debit | Credit |
|---|---|---|
| Goods come | Stock 1,000; waiting 180 | Supplier 1,180 |
| Found in GSTR-2B, conditions confirmed | – | – (state changes only) |
| Claimed in the return | Input CGST 90, SGST 90 | Waiting 180 |
| Not paid for 180 days | Given back 180 | Input CGST 90, SGST 90 |
| Paid and claimed again | Input CGST 90, SGST 90 | Given back 180 |

| | |
|---|---|
| **Today in the program** | Credit is booked at once and lowers "Net payable" in the GST summary. **That can show too little tax** |
| **Recommended behaviour** | The states above. First step without any change of books: call the figure "GST on purchases, not checked with GSTR-2B" |
| **Database** | State, amount, return period, reason, who and when, per purchase line and tax head; history of every change; import of GSTR-2B |
| **Tests** | I1 to I18 |
| **Confidence** | High for the conditions. Medium for the account |
| **Unresolved** | Credit given back and claimed again: [rule 37(4)][r37] says the last day does not apply. [Circular 261/07/2026][c261] (copy), written for banks, says it does |
| **Professional needed** | Yes, for that point and for shops with both taxed and tax-free sales |

---

## Q9. Old credit in a shop without a GSTIN

**Scenario.** A shop without a GSTIN bought goods for ₹1,000 plus ₹180. The program booked ₹180 as credit. Half is sold.

**Answer: the shop never had this credit.** [Section 16(1)][s16] gives it only to a "registered person". The ₹180 belong to the cost of the goods: accounting standard [AS 2][as], paragraph 7, counts taxes as cost unless they can be recovered.

| | Booked | Right |
|---|---:|---:|
| Stock left (half) | 500 | 590 |
| Cost of goods sold | 500 | 590 |
| GST credit | 180 | 0 |
| Profit | 90 too high | |

**There is no single entry for everybody.** It depends on the year and on what is closed.

| Case | Correction in the books | Tax return |
|---|---|---|
| **A. Purchase and sale in this open year** | Today: debit stock 90, debit cost of goods 90; credit input CGST 90, SGST 90 | None filed yet for income tax |
| **B. Year closed; goods still there** | Today: debit stock 180, credit input GST 180. No effect on profit | Value of the old closing stock was too low: ask a professional |
| **C. Year closed; half was sold in it** | Today: debit stock 90, debit **prior period item** 90; credit input GST 180. Shown separately (AS 5). **The old year stays closed** | Old profit was 90 too high. See below |
| **D. Business using Ind AS** | A material error is corrected in the old figures (Ind AS 8) | **Professional only** |
| **E. Shop had a GSTIN, only not typed in** | No error. Complete the record | None |
| **F. Shop has a GSTIN, supplier had none** | Like A to C | The credit may stand in a GST return: **professional only**, interest is possible |
| **G. Shop registered later** | Credit for stock can be possible: section 18(1), form ITC-01, 30 days, invoice not older than one year | **Professional** |

**Income tax**
- A shop that pays by the flat rate on turnover (8% or 6%): cost does not enter the calculation. Our reading.
- Others: a lower profit needs a *revised* return within its time. An *updated* return cannot lower the tax. The time limits changed in 2026, and we did not read the final Act. So: ask.

**Safe way for the correction**

1. List the affected purchases, read only. The [queries exist](../competitive-audit/STAGE_1_HISTORICAL_GST_REVIEW.md); running them on live needs your approval.
2. The shop confirms: was there a GSTIN on the date of purchase?
3. The program finds how much of each purchase is left. If it cannot, it says so. It never guesses.
4. It proposes the case and the entry. **The shop decides, or its accountant.**
5. New entry with **today's** date, a reason, and a link to every purchase. The old purchase stays as it is.
6. The value per piece in stock must follow, otherwise the next sale is wrong again.
7. Can be taken back by an opposite entry.

**Records.** For registered businesses, entries may not be erased, and a log of every change is needed ([rule 56(8)][r56]). For companies, the software must log every change since 1 April 2023. We should keep this for everybody.

| | |
|---|---|
| **Recommended behaviour** | A guided correction, one shop at a time. **No automatic correction, no change of old documents** |
| **Database and books** | New table for corrections with case, reason, link. Account "prior period items" is missing in our list |
| **Tests** | H1 to H10 |
| **Confidence** | High that there is no credit, and for case A. Medium for B and C |
| **Professional needed** | **Yes** for D, F, G, for tax returns, and for closed years with larger amounts |

---

## Found on the way

Not asked, but it changes GST figures.

| # | Finding | Law | Program today |
|---|---|---|---|
| N1 | **Advance for a service** (repair, tailoring, hotel, workshop): GST is due when the money comes | [Section 13(2)][s13]: invoice "or the date of receipt of payment, whichever is earlier" | No GST on advances |
| N2 | Advance for **goods**: no GST until the invoice | [Notification 66/2017][n66], 15 Nov 2017. Not for composition | Right |
| N3 | Trades with a rate that excludes credit | Table in Q8 | Built on 1 January 2027 (step 2), not released: cost, except for goods sold on as they are |
| N4 | **Composition**: may not charge GST or take credit | [Section 10(4)][s10] | Built on 1 January 2027 (step 2), not released: bill of supply, no credit, no sale to another state |
| N5 | E-invoice for own invoices from 1 Jan 2027 (above ₹5 crore) | [4/2026-Central Tax][n04] | No function |

---

## Added on 1 January 2027: beauty and physical well-being services

| | |
|---|---|
| **Question** | At which rate does a salon bill? |
| **Law** | Notification 15/2025-Central Tax (Rate), 17 September 2025, serial 35(i): services of **group 99972** at 2.5% + 2.5%, credit on goods and services not taken, from 22 September 2025. Read on a government site |
| **Official view** | [Answers of the finance ministry](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2167151), questions 8 and 9: no choice of 18% with credit; shared credit is given back in proportion. What belongs to the group: [explanatory notes](https://gstcouncil.gov.in/sites/default/files/2024-02/explanatory_notes_01oct19.pdf) |
| **In the group** | 999721 hair, 999722 cosmetic treatment and nails, 999723 massage, spa and fitness, 999729 waxing, tattoo and others |
| **Not in the group** | 99971 laundry, 99973 funerals, 99979 other services, 999293 training, goods sold over the counter |
| **Open** | Packages paid before 22 September 2025; yoga classes, hair transplants, bridal make-up; the states except Maharashtra |
| **For us** | A rule with its date, which a person approves. Old bills stay. [Report](../qa/MODULE_ACCEPTANCE_REPORTS/05-gst-2b-beauty-services.md) |
| **Confidence** | High for group, rate and day. Low for the open points |

## Conflicts between sources

| Point | One side | Other side | What we do |
|---|---|---|---|
| Section 15(3)(b), old conditions | The tax office's page prints them under the new text | Finance Act 2026 replaced the whole clause | Follow the Act |
| Delivery shown separately | Circular 47: each part its own rate | Act 2(30), FAQ on mining, Gujarat ruling: one supply | Follow the Act; external review |
| Reclaiming after the last day | Rule 37(4): no limit | Circular 261 (banks): limit applies | Do not decide; warn |
| Portal's invoice system mandatory? | Blogs: yes, since April or July 2026 | Consultation paper of autumn 2026: figures can still be edited | Follow the paper |
| Amendment Bill | Parliament's list had no assent on 31 December | The Gazette of 31 December prints both Acts | Acts 26 and 27 of 2026 |

## Not read

- State Acts and state notifications, except by secondary sources for Tamil Nadu.
- The final Finance Act 2026 for income tax, and the Taxation and Other Laws (Amendment) Act 2026.
- The present edition of form GSTR-9C.
- The Amendment Acts line by line against the tables of Q7.
- Whether a shop under the composition scheme must print HSN codes at all. Rules 5 and 49 and section 10 themselves were read in the official text on 1 January 2027: [checklist](BILL_OF_SUPPLY_CHECKLIST.md).
- Pages of the GST portal, the income tax site and the company ministry that refuse automatic reading. Copies on other sites were used and are marked.
- Later changes of the restaurant entry between 2019 and 2025 one by one.

**Next look at the law:** before each release that touches GST, and the two Amendment Acts before 1 April 2027.

[n9i]: https://courier.cbic.gov.in/advisory/2025/NOTIFICATION%20NO.%209_2025-INTEGRATED%20TAX%20%28RATE%29%20-1759486719.pdf
[n9c]: https://www.taxheal.com/wp-content/uploads/2025/09/266209-9-2025-central-tax-rate-17.09.25.pdf
[s2]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter1/section2_v1.00.html
[s8]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter3/section8_v1.00.html
[s9]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter3/section9_v1.00.html
[s10]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter3/section10_v1.00.html
[s13]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section13_v1.00.html
[s14]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section14_v1.00.html
[s15]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section15_v1.00.html
[s16]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter5/section16_v1.00.html
[s17]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter5/section17_v1.00.html
[s24]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter6/section24_v1.00.html
[s31]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section31_v1.00.html
[s34]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html
[s49]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter10/section49_v1.00.html
[s51]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter10/section51_v1.00.html
[r35]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter4/rule35_v1.00.html
[r36]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter5/rule36_v1.00.html
[r37]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter5/rule37_v1.00.html
[r47a]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule47A_v1.00.html
[r53]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule53_v1.00.html
[r56]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter7/rule56_v1.00.html
[r85]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter9/rule85_v1.00.html
[faq]: https://cbic-gst.gov.in/gst-rates-faq.html
[m31]: https://www.gstcouncil.gov.in/sites/default/files/Minutes/Signed-Minutes-31st-GST-Council-Meeting.pdf
[mining]: https://gstcouncil.gov.in/sites/default/files/2024-02/faq-minin.pdf
[c47]: https://gstzen.in/a/central-tax-circular-472018-clarifications-of-certain-issues-under-gst.html
[c92]: https://cbic-gst.gov.in/pdf/circular-cgst-92.pdf
[c251]: https://delhitradetax.delhi.gov.in/sites/default/files/dvat/public-notice/circular_no_08_2025.pdf
[c261]: https://a2ztaxcorp.net/wp-content/uploads/2026/10/Circular-No-261-07-2026.pdf
[c57]: https://tutorial.gst.gov.in/downloads/news/press_release.pdf
[consult]: https://taxguru.in/wp-content/uploads/2026/11/note-on-proposed-alternate-mechanism-for-making-amendment-of-liabilities-and.pdf
[f9c]: https://cbic-gst.gov.in/pdf/01062021-CGST-Rules-2017-Part-B-Forms.pdf
[as]: https://cga.nic.in/writereaddata/CompendiumofAccountingStandards.pdf
[bhandari]: https://www.livelaw.in/pdf_upload/2026/07/28/bhandari-scrap-traders-sc-16-2-c-689825.pdf
[n03]: https://cdn.taxo.online/wp-content/uploads/2026/10/central-tax-03-gst-27102026-1.pdf
[n04]: https://taxinformation.cbic.gov.in/view-pdf/1010781/ENG/Notifications
[n7]: https://taxinformation.cbic.gov.in/view-pdf/1000920/ENG/Notifications
[n09]: https://taxinformation.cbic.gov.in/view-pdf/1010182/ENG/Notifications
[n0725]: https://taxinformation.cbic.gov.in/view-pdf/1010275/ENG/Notifications
[n0522]: https://taxinformation.cbic.gov.in/view-pdf/1009435/ENG/Notifications
[n15]: https://taxinformation.cbic.gov.in/view-pdf/1010453/ENG/Notifications
[n20]: https://taxinformation.cbic.gov.in/view-pdf/1000907/ENG/Notifications
[n29]: https://taxinformation.cbic.gov.in/view-pdf/1000930/ENG/Notifications
[n0624]: https://taxinformation.cbic.gov.in/view-pdf/1010171/ENG/Notifications
[n0426]: https://taxinformation.cbic.gov.in/view-pdf/1010801/ENG/Notifications
[n0626]: https://taxinformation.cbic.gov.in/view-pdf/1010783/ENG/Notifications
[n0826]: https://taxinformation.cbic.gov.in/view-pdf/1010785/ENG/Notifications
[n66]: https://gstcouncil.gov.in/sites/default/files/2024-05/notfctn-66-central-tax-english.pdf
[sansad]: https://sansad.in/ls/legislation/bills
[bill]: https://prsindia.org/files/bills_acts/bills_parliament/2026/CGST_(A)_Bill_2026.pdf
