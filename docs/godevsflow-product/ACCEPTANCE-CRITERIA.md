# Acceptance criteria

A phase is accepted on evidence: a passing test, a recorded rehearsal or a named person's trial. "It looks right" is not evidence.

## Every feature

- [ ] Requirement and exceptions agreed
- [ ] Works on web **and** mobile, or is on the approved exception list
- [ ] Server enforces permission, branch, tenant and entitlement
- [ ] Automated tests for normal use, refusal, repeat request and another tenant
- [ ] Loading, empty, error, locked and offline states seen
- [ ] Keyboard and screen reader checked
- [ ] Audit entry visible
- [ ] Help article and change note written
- [ ] No unfinished ability mentioned publicly

## P0

| Area | Given | Then |
|---|---|---|
| Ledger | An account with more than 2,000 lines | Closing balance equals the full total |
| Drawer | A cash sale and a cash refund in one shift | Expected cash is the difference |
| Refund | An unpaid credit bill is returned | Balance falls; no cash or store credit is given |
| Credit note | Another customer tries to use it | Refused |
| Repeat | The same payment is sent twice | One payment |
| Correction | A receipt is cancelled | Bills reopen, ledger is reversed, reason is kept |
| GST | A bill from a closed month is cancelled | Refused, credit note offered; past figures unchanged |
| GST | An eligible expense carries GST | It appears in input credit |
| Batches | Two part returns of a two-batch bill | Each unit goes back to its own batch |
| Branch | One-branch user attempts the five verified actions | All refused |
| Revocation | A connected user is disabled | Live connection closes within 5 seconds |
| Password | A reset link is used twice | Second use refused; old sessions ended |
| Platform | TeamGoDevs staff sign in without a second factor | Refused |
| Setup | Empty production-like database | First admin, plans, published modules; second run changes nothing |
| Plans | A new business on each plan | Makes a bill without help |
| Payment | Repeated, late, false and out-of-order webhooks | Right state, one charge |
| Counter | Reload, lost reply, change of user | Bill kept, saved once, nothing shown to the next user |
| Backup | A restore into an empty server | Ledger and stock checks pass within the agreed time |
| Alert | A forced failure | A named person is told |

**P0 is complete when** all rows pass, existing tests pass, and an accountant has reviewed the GST rules.

## P1

| Area | Criterion |
|---|---|
| Independence | Five people unfamiliar with the product go from website to first bill without help |
| Launch industries | Two real businesses each, for two weeks, with money and stock reconciled |
| Limits | 50 parallel requests cannot pass a limit |
| Billing | Trial, buy, upgrade, downgrade, fail, retry, refund and cancel rehearsed with test payments |
| Templates | A template update leaves every customer change intact |
| Import | 5,000 products with errors: clear report, repeat adds nothing |
| Support | Isolation tests pass for conversations, files, search and notifications |
| Mobile | Parity test passes; real iPhone and Android tested; store builds signed |
| Speed | Targets in TECHNICAL-ARCHITECTURE met on staging, with results recorded |
| Security | Independent test has no open critical or high finding |
| Website | Every claim linked to proof; legal pages reviewed |
| Operations | One full week on staging with alerts handled and a rehearsed rollback |

## P2

| Area | Criterion |
|---|---|
| Industry | The "ready" checklist passes for each one |
| GST files | Accepted by the official validation tool; accountant's approval |
| API and webhooks | A key cannot exceed its rights; repeated delivery is harmless; logs explain failures |
| Portals | An outside person cannot reach staff routes or another party's records |
| Studio | Draft invisible to users; rollback restores exactly |
| Metering | Totals equal recorded events |

## P3

| Area | Criterion |
|---|---|
| AI access | A restricted user cannot obtain restricted figures by any wording in the test set |
| AI action | Nothing posts, pays or deletes without a person's approval |
| AI quality | Agreed accuracy on the test set, published internally |
| Documents | A malicious document cannot change behaviour |
| Automation | Loops stop; test runs change nothing |

## P4

| Area | Criterion |
|---|---|
| Enterprise | One installation created, upgraded, backed up, restored and removed from written steps |
| Verticals | Specialist sign-off where regulated |
| Country | Local tax professional confirms results |

## Release gate

Tests green on the exact version · migration tested on a copy · rollback ready · parity checked · claims checked · known issues listed · **owner approval recorded**.
