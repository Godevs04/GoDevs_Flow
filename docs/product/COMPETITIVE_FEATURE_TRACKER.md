# Competitive feature tracker

Large product capabilities and how far they are. A step counts only with evidence: a test result, a report or a named approval.

**Gates, in this order:** audit, design, owner approval, built, tested, real devices, live approval, live and checked.

| Capability | Direction | Audit | Design | Architecture approval | Built | Tested | Real devices | Live | State |
|---|---|---|---|---|---|---|---|---|---|
| Several businesses, phase 1 | Approved, 31 Dec 2026 | Done | Done, 31 Dec 2026 | **Open** | No | No | No | No | **Not implemented** |
| Several legal entities, phase 2 | Approved, 31 Dec 2026 | Done | Outline only | Not asked yet | No | No | No | No | **Not implemented** |

## Several businesses and legal entities under one owner

- **Goal:** one login for boutique, pharmacy and restaurant, as divisions of one company or as separate companies. Each keeps its own books, stock, numbers, people and plan. The owner sees all of them side by side.
- **Type:** major platform capability.
- **Papers:** `MULTI_BUSINESS_AUDIT.md`, `MULTI_BUSINESS_DESIGN.md`, `MULTI_BUSINESS_APPROVAL.md`.
- **Waiting for:** seven decisions of the owner. The accountant's first answer is needed before step 4, the others before phase 2.
- **Before it:** merge requests 21 to 26.
- **Finished when:** tests G1 to G21 pass, including real phones. Until then it is not called implemented, verified or ready, and it is not advertised.

| Step | Phase | State |
|---|---|---|
| 1 Person, joining logins, two-step sign-in | 1 | Not started |
| 2 Session per person and switching | 1 | Not started |
| 3 Account, group, legal entity, GST registration | 1 | Not started |
| 4 Add a business, prefix, reserved numbers | 1 | Not started |
| 5 People over several businesses | 1 | Not started |
| 6 Central dashboard and drill-down | 1 | Not started |
| 7 GST summary per GSTIN over divisions | 1 | Not started |
| 8 More number formats | 1 | Not started |
| 9 Subscriptions in one list, console | 1 | Not started |
| 10 Acceptance and trial | 1 | Not started |
| 11 Statement of one company over its divisions | 2 | Not started |
| 12 Trade between own companies | 2 | Not started |
| 13 Settlements between own companies | 2 | Not started |
| 14 Consolidated statements | 2 | Not started |
| 15 One invoice for the account | 2 | Not started |

Each step needs its own approval to merge, and a separate one for a change of the live database.
