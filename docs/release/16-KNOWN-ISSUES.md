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
| A shop without a GSTIN can still add GST to its bills when an item has a GST rate. Since 27 December 2026 such a bill is headed "Invoice", not "Tax invoice", but the tax is still on it | High for compliance | Only a registered shop may collect GST. Decide with the accountant: warn, or set the rate to 0 while the GSTIN is empty. Existing bills must not change |
