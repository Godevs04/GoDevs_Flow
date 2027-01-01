# The GSTR-2B file: what is official, what is not, and what the program reads

1 January 2027 · for GST step 3, [credit in states](../product/GST_CREDIT_STATES_SCOPE.md)

**No real file from the GST portal has been read yet.** Everything below comes from papers and published examples.

## 1. Sources

| Source | Kind | What it gives |
|---|---|---|
| [GSTN manual on GSTR-2B][manual] | Official | The tables, the download as JSON, credit to give back under rule 37A, rejected documents. **No field names** |
| [GSTN manual of the matching tool][tool] (48 pages) | Official | That the JSON file is made to be opened in this tool. No field names |
| [GSTN questions and answers on GSTR-2B][faq] | Official | Meaning of the tables, reasons for "not available", how corrections are shown |
| GSTN list of fields "GSTR2B - Get All Details attributes", version 4.5, on developer.gst.gov.in | Official | **Not read.** It exists, but the site refuses automatic requests. It has to be opened by a person in a browser. It describes the interface for software partners, so it may differ from the file of the portal |
| [GSTN advisory of 23 September 2025][adv1] and [of 8 October 2025][adv2] | Official, copies at the Maharashtra GST department | Pending credit notes, and stating how much credit to reduce |
| [India Compliance][ic], open source | Secondary | Two example files and the field names. Names were taken over, no program code |
| [Calci][calci] and [Studycafe][study] | Secondary | Versions of the interface, meaning of some letters |

So official descriptions exist, but none that we could read gives the names inside the file. Those rest on secondary sources.

## 2. What is settled officially

| Question | Answer | In the program |
|---|---|---|
| Parts of the statement | Available, not available, reversal, rejected ([manual][manual]) | All four are told apart |
| Why "not available"? | Two cases only: too late under section 16(4), or supplier and place of supply in one State and the buyer in another ([FAQ][faq]) | No claim |
| Is "available" enough to claim? | **No.** Other rules can forbid it; the taxpayer must check himself ([FAQ][faq]) | A person confirms each claim |
| What does a corrected bill show? | The list shows the revised amounts, the summary only the difference ([FAQ][faq]) | The corrected bill takes the place of the first. Summaries are never used as amounts |
| Reversal | Rule 37A: the supplier did not file the return with the tax. Bills and debit notes, not credit notes ([manual][manual]) | No claim. A claim made before is pointed out |
| Rejected | Rejected by the business in the Invoice Management System; not carried to GSTR-3B ([manual][manual]) | No claim |
| Quarterly filers | One statement for the quarter ([FAQ][faq]) | Kept under the month in the file |

## 3. Forms the program reads

| | Older form | Newer form |
|---|---|---|
| Taxes | Per rate, in `items` | On the bill. With both, they must agree |
| Rejected documents | – | `docRejdata` |
| Credit to give back | – | `itcrev` |
| Known from | Example named 3.0 | Example named 4.0 |

Both examples carry the same mark `version: 1.0`, so the program goes by the form and not by the mark. Names added later (4.1: `itcRedReq`, `decl…`, `remarks`) are known from a secondary source.

## 4. What happens to each part

| Part | The program |
|---|---|
| Bills, bills of online operators (`b2b`, `ecom`) and their corrections; credit and debit notes | Reads them |
| Credit from a head office (`isd`), imports (`impg`, `impgsez`) and their corrections | Counts and names them. **Their credit is not counted yet** |
| Reduction of credit stated on the portal | Counts and names it. The amount is not used |
| Summaries | Used only to find what is missing |
| **Unknown part with anything in it, anywhere** | **Refuses the whole file and names the part** |
| Known part in an unknown form | Refuses the file |
| Unknown single detail | Reads on, and names it with how often it occurs |
| Bill without amounts, without a word on credit or on reverse charge, or with an unknown letter there | Refuses the file |
| No readable summary | Reads on, and says that it cannot tell whether bills are missing |
| GSTR-1 or GSTR-2A by mistake | Refuses it and says so |
| Over 10 MB or 50,000 documents, broken, another GSTIN, a month to come | Refuses it |

A refused file leaves nothing behind. What is not used is kept with the statement and shown when it is opened.

## 5. Not known

- Whether the file of the portal has exactly the form of the examples.
- How the portal marks the parts of a split file. The program counts against the summary instead.
- Whether the list of credit to give back has amounts. In the example it has none, so the screen says "Not stated".
- How a bill is shown after the supplier paid late. Until that is known, **a bill once listed for reversal stays blocked in the program.**
- The letter `T` for "available", named by one secondary source as "temporarily available". Such a file is refused.

[manual]: https://tutorial.gst.gov.in/userguide/returns/Manual_gstr2b.htm
[tool]: https://tutorial.gst.gov.in/downloads/matchingtool.pdf
[faq]: https://tutorial.gst.gov.in/userguide/returns/FAQ_gstr2b.htm
[adv1]: https://www.mahagst.gov.in/public/uploads/gstnadvisory/1760528794_371%20Advisory%20New%20Changes%20in%20Invoice%20Management%20System%20(IMS).pdf
[adv2]: https://www.mahagst.gov.in/public/uploads/gstnadvisory/1768890416_375%20Attention%20%20Important%20Advisory%20on%20IMS.pdf
[ic]: https://github.com/resilient-tech/india-compliance
[calci]: https://calci.in/tools/gstr-json-to-excel/
[study]: https://studycafe.in/key-updates-introduced-in-ims-dashboard-of-gst-portal-381351.html
