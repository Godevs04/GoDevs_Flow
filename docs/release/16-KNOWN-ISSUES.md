# 16 · Known issues

What blocks the release is listed in the [overview](README.md). App limits are in [docs/mobile/13](../mobile/13-KNOWN-ISSUES.md).

| Issue | Severity | What to do |
|---|---|---|
| Closed businesses are erased only when an operator runs a command | High for compliance | Run it weekly, or automate it before launch ([12](12-PRIVACY-DATA-INVENTORY.md)) |
| No email is sent, so deletion is confirmed only on screen | Medium | Set up SMTP and add the messages |
| No password reset | Medium | A reviewer or user who forgets a password needs an administrator |
| Ownership cannot be passed to someone else | Medium | An owner who leaves must close the business or ask support |
| No crash reporting or server monitoring | Medium | Choose tools before launch, then update the privacy answers |
| On a database server not set to UTC, stored times were 5½ hours early | High where it applies | Being fixed separately. Use UTC in production |
| Privacy policy and terms have not been read by a lawyer | High | Legal review |
| The app is version 0.1.0 | Low | Choose the first public version, for example 1.0.0 |
