# Bill of supply and composition scheme: checked against the law

1 January 2027. For the owner and the developers. This is our own comparison with the official texts, **not a certificate**. No chartered accountant has read it. It describes branch `gst/2-composition` (request 41), which is **not released**.

## 1. Bill of supply, field by field

Law: [rule 49 of the CGST Rules](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule49_v1.00.html), with the changes of notifications 74/2018 (signature) and 31/2019 (QR code).

"Large paper" is A4, A5 and letter from the website. "Receipt" is the 58 and 80 mm paper, from the website and sent straight to the printer. "Phone" is the PDF of the phone app.

| Rule | Asks for | Large paper | Receipt | Phone | Note |
|---|---|---|---|---|---|
| 5(1)(f) | The words "composition taxable person, not eligible to collect tax on supplies" **at the top** | Yes, first line | Yes, first line | Yes, first line | |
| 31(3)(c) | "Bill of supply" instead of a tax invoice | Yes | Yes | Yes | The heading of a template cannot change it |
| 49(a) | Name, address and GSTIN of the seller | Yes | Yes | Yes | The scheme cannot be chosen before every branch has a street and a city |
| 49(b) | Number of at most 16 letters, digits, "-" or "/", once in a financial year | Yes | Yes | Yes | The number series refuses anything longer |
| 49(c) | Date | Yes | Yes | Yes | |
| 49(d) | Name, address and GSTIN of the customer, **if registered** | Yes | Yes | Yes | **Gap:** the address is printed when it is on file. The program does not ask for it |
| 49(e) | HSN code of goods, or code of a service | Yes | Yes | Yes | **Gap:** empty when the item has none. Whether the duty holds for the composition scheme at all is not clear, so we print it |
| 49(f) | Description | Yes | Yes | Yes | |
| 49(g) | Value after discount | Yes | Yes | Yes | |
| 49(h) | Signature of the seller or a representative | Space to sign | Space to sign | Space to sign | Not needed on an electronic bill under the IT Act. We offer no digital signature |
| 49, proviso | QR code, if the government asks for one | No | No | No | We found no such demand for bills of supply |
| 49, proviso | Under ₹200 no bill is needed, if the customer is not registered and does not ask; then one bill for the day | – | – | – | Not built. The program makes a bill for every sale, which is allowed |
| 10(4) | No tax charged | Yes | Yes | Yes | No rate, no CGST, SGST or IGST, and no "GST included" |

**A template cannot hide any of this.** Before 1 January 2027, 12:30, this branch could: address, GSTIN, HSN and signature followed the switches of the template, receipts had no HSN and no space to sign.

**Credit note.** Section 34 speaks only of tax invoices, rule 53(1A) also names bills of supply. We print it with the full details, without tax, and with the number **and date** of the first bill.

## 2. Who may be under the scheme, and what it forbids

Law: [section 10 of the CGST Act](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter3/section10_v1.00.html), rules 3 to 7; for the place of a sale, sections 10 and 12 of the IGST Act.

| Rule | What the program does | State |
|---|---|---|
| No supply of goods **or services** to another state | Refuses the bill, preview, quotation, order and online order | Done |
| What counts is **where the supply takes place**, not where the customer lives | A meal, a room, a treatment or a haircut done here is a local sale, also for a guest from another state | Corrected |
| Goods for a customer with an address in another state | Refused. Since 1 October 2023 the address on the bill decides, for customers without GSTIN too | Done |
| Other services (repair, tailoring, laundry) for a customer of another state | Refused: they count at the customer's address | Done |
| A bill with both kinds | Refused, with the advice to bill the service on its own | Done |
| Goods to an own branch in another state are a supply to another state | Transfer refused, also one asked for before | Corrected |
| Buying from other states is allowed | Allowed | Done |
| One choice for **all registrations of one PAN**, in all states | One scheme for the business. A branch with another PAN is refused | Corrected |
| Registrations of the same PAN that are not in GoDevsFlow | Cannot be seen. The owner confirms it, and the confirmation is kept | Confirmed by the owner |
| Turnover: ₹1.5 crore, ₹75 lakh in eight states; ₹50 lakh for the 6% scheme | Cannot be seen for the whole PAN. The owner confirms it | Confirmed by the owner |
| Excluded: makers of ice cream, pan masala, tobacco, aerated water, bricks; services through an online platform | The owner confirms it | Confirmed by the owner |
| A day in the future | Refused. The change is entered on the day it begins | Done |
| Signboard "composition taxable person" | Named in the form and the guide | Named only |

**One PAN in several states.** Every registration must choose the scheme, and each needs its own GSTIN and number series. They may not send goods to each other across the border. In practice such a business can use the scheme only when its branches work apart.

## 3. The tax still has to be paid

**A business under the scheme owes tax on its turnover.** It pays with form CMP-08 by the 18th after each quarter and files GSTR-4 by 30 June. GST on reverse charge comes on top. **GoDevsFlow works none of it out.** Settings, the GST summary and the guide say so.

Also not worked out: credit on stock when entering (ITC-03) or leaving (ITC-01) the scheme.

## 4. Not clear, or not covered

| Point | What we do |
|---|---|
| Goods handed over at the counter to a business of another state | Disputed. Refused, the careful side |
| A local customer's goods sent to another state | The program sees the customer's address, not where the goods go. It cannot refuse this |
| Outdoor catering or a home visit in another state | The program takes the branch as the place. Wrong in this case |
| Coaching, events, flats, building work, transport | Have rules of their own about the place. Not built; they follow the customer's address. Matters for schools, builders and carriers **also under the regular scheme** |
| Special economic zones | Always a supply to another state. The program does not know such customers |

## 5. Also corrected for shops that charge GST

Salons, restaurants and clinics billed IGST to a guest whose address is in another state. The law wants CGST and SGST, because the service is done here. New bills are right; **old bills are not touched**. The total is the same, only the kind of tax differs. The live website still has this fault until the release.

A bill with a haircut **and** goods still follows the customer's address. Two bills would be exact.
