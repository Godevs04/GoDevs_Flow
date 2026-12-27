# 16 · Known issues

What blocks the release is listed in the [overview](README.md). App limits are in [docs/mobile/13](../mobile/13-KNOWN-ISSUES.md).

| Issue | Severity | What to do |
|---|---|---|
| Closed businesses are erased only when an operator runs a command | High for compliance | Act on the mail that comes when the 30 days are over ([12](12-PRIVACY-DATA-INVENTORY.md)) |
| Deletion is confirmed only on screen, not by mail | Medium | Add the message |
| Ownership cannot be passed to someone else | Medium | An owner who leaves must close the business or ask support |
| No crash reporting or server monitoring | Medium | Choose tools before launch, then update the privacy answers |
| On a database server not set to UTC, stored times were 5½ hours early | High where it applies | Being fixed separately. Use UTC in production |
| Privacy policy and terms have not been read by a lawyer | High | Legal review |
| Apple asked for more information on version 1.0 (5) | High | Send the [reply and the video](19-APP-REVIEW-REPLY.md) |
| GST paid on purchases is kept as input credit even when the shop has no GSTIN. Such a shop cannot claim it; the GST is part of what the goods cost | Medium | Ask the accountant, then book it to cost for shops without a GSTIN |
| A shop counts as registered when a GSTIN is entered. The app does not know the composition scheme, whose members have a GSTIN but may not collect GST | High for a composition shop | Until it is built, such a shop should not enter its GSTIN, and should add it to the terms on the bill |
| A bill made before a shop registered is headed "Tax invoice" when it is printed again after the GSTIN is entered. Its amounts are unchanged and it carries no GST | Low | Keep the seller's GSTIN with each bill (needs a database change) |
