# GST step 0, honest words: acceptance report

1 January 2027 · branch `gst/0-honest-words`, on top of request 32 · decisions D8, D10

**Asked of the owner:** accept / do not accept.

## Why

The GST summary called the GST on purchases "input tax credit" and the difference "net GST payable". Nothing had been compared with GSTR-2B, so a shop could believe it owed less than it does. Shops under the composition scheme were not told clearly enough that the program is not made for them.

**Only words changed. No figure, rate, bill or booking changed, and nothing in the database.**

## What a shop notices

| Place | Before | Now |
|---|---|---|
| Money → Financial statements → GST summary | Input tax credit · Net GST payable | GST on purchases, "Not checked with GSTR-2B" · Estimated GST to pay, with a note |
| The same as a CSV file | Input tax credit · Net payable | GST on purchases (not checked with GSTR-2B) · Estimated GST to pay |
| Money, on website and phone | GST to pay | Estimated GST to pay, with a note |
| Purchase receipt | Input tax by rate | GST on this purchase, by rate |
| Settings → GSTIN | – | "The composition scheme is not supported yet" |
| Website, questions | – | "What does it not do for GST?" |
| Guide | – | Composition, GSTR-2B, reverse charge and e-invoices named as limits |

**Mind:** whoever reads the CSV file with a program of their own must look for the new line names.

## Tests

| Set | Result |
|---|---|
| Website units | 139 passed |
| Shared rules | 126 passed |
| Phone app | 257 passed |
| Server: exports and GST registration | 18 passed, 1 skipped (needs Redis) |
| Types and style | clean |
| Looked at | GST summary, Money and Settings on the website, at desktop and phone size |

The whole server and browser suites run on GitHub with the request. One server test and one website test asked for the old words and now ask for the new ones.

**Not tested:** the phone app on a real phone. Its new words need a new build.

## Release

No database step. The way back is the earlier program. Merge and publishing wait for the owner.
