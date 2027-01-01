# Message to the accountant: nine GST questions

**State: never sent, and no longer planned.** On 31 December 2026 the owner ordered our own [legal research](../compliance/GST_LEGAL_RESEARCH_REGISTER.md) instead. It can serve later for the [open points](../compliance/EXTERNAL_REVIEW_REQUIRED.md). For a chartered accountant who does not know our program. It holds no data of any customer. Replace the words in [brackets] before sending.

---

**Subject: Nine GST questions for our billing software. Your written answer, please**

Dear [name],

we make GoDevsFlow, a billing and stock program for shops in India. It calculates GST on sales and books GST on purchases. On nine points we found no clear answer in the law, or we need your confirmation before we change the program.

For each question, please give us:
- your answer in one or two sentences,
- the section, rule or notification, with its date,
- whether we may build it into the program for all shops, or whether each shop must ask its own accountant.

**Questions 1 and 9 are the most urgent.** Please answer these two first if the others need more time.

**A. Shoes and clothes: 5% up to ₹2,500 per pair or piece, 18% above**

**1. Prices that include GST, between ₹2,625.01 and ₹2,950**
Example: a pair is sold for ₹2,700 including GST. At 5% the value is ₹2,571.43, which is above ₹2,500 and asks for 18%. At 18% the value is ₹2,288.14, which is below ₹2,500 and asks for 5%.
Which rate is right, and on what basis? *Today the program charges 18% and shows the shop a notice.*

**2. Discount on the whole bill**
Example, prices before GST: one pair at ₹2,600 and one at ₹1,000, with ₹360 off the bill. Shared by value, the pairs cost ₹2,340 and ₹900.
May the first pair then be billed at 5%? *Today the program shares the discount by value and decides the rate afterwards, so yes.*

**3. Packing and delivery**
Example: a pair at ₹2,450 before GST, plus ₹100 for delivery by the shop.
Does the ₹100 count towards the ₹2,500, so that the pair is taxed at 18%? *Today the program looks only at the price of the pair. A charge is a separate line.*

**4. Discount after the sale**
Example: a pair is billed at ₹2,600 plus 18%. A week later the shop gives ₹200 back, so ₹2,400 remain.
Does the rate of the first bill stay 18%, also on the credit note? *We assume yes.*

**5. Credit notes since 1 November 2026 for earlier sales**
Section 15(3)(b) was replaced on that date (Notification 03/2026-Central Tax). Example: sale in September 2026, discount with a credit note in December 2026, no agreement made beforehand.
Does the new rule hold, or the old one?

**B. Purchases**

**6. Reverse charge**
Our customers are shops, wholesalers, restaurants, small factories, workshops, building contractors and transport businesses. We know of shop rent from a landlord without registration, goods transport, lawyers, security services, metal scrap, and the four kinds of waste added on 1 November 2026.
Which cases matter for these businesses today? Please name for each the notification, the date from which it holds, and the conditions on both sides. *Today the program does not calculate reverse charge on a shop's purchases.*

**7. CGST (Amendment) Bill 2026**
Both houses passed it on 24 and 28 December 2026, as far as we know.
Has it received assent? Which parts start on 1 April 2027, and do they change input credit for shops?

**8. Purchase not yet in GSTR-2B**
Example: goods received in January with ₹900 GST; the supplier has not reported the invoice.
May the books show the ₹900 in a separate account, "GST credit waiting", and move it to credit when it appears in GSTR-2B? *Today the program counts it as credit on the day of the purchase.*

**C. Correcting old books**

**9. A shop without a GSTIN that booked GST credit**
Until 31 December 2026 the program booked GST on purchases as credit even when the shop had no GSTIN. New purchases are now booked as cost. Old entries are unchanged.
Example: goods for ₹1,000 plus ₹180 GST. The books show stock ₹1,000 and credit ₹180. Half of the goods are sold. We would book today: ₹90 to stock, ₹90 to cost of goods sold, and ₹180 out of credit.
- Is one such entry on today's date enough within the same financial year?
- What must be done if the purchase was in an earlier year whose accounts are closed or whose income tax return is filed?

If a question depends on facts we did not give, please tell us which ones.

Thank you and best regards,
[your name]
TeamGoDevs, GoDevsFlow

---

## For the owner, not part of the message

- We found no official text that settles question 1. The answers will decide how the program behaves for every shop, so ask for them in writing.
- Until the answers are there, nothing changes in the program or in old records.
- Our sources: [the legal rules](STAGE_1_GST_LEGAL_RULES.md).
