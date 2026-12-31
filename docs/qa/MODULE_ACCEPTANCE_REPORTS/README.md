# Module acceptance

One file for each module, named `<number>-<module>.md`, made from [TEMPLATE.md](TEMPLATE.md). The owner accepts a module; nobody else.

## Accepted modules

None yet. **Phase Zero** was accepted on 31 December 2026 with open points: [report](../../releases/PHASE_ZERO_ACCEPTANCE_REPORT.md).

## The gate

One module at a time. The next one begins only when the present one has no open P0 or P1 defect, no failing acceptance test and no missing screen, and when the owner has accepted it.

| | Steps |
|---|---|
| **Understand** | 1 look at what exists · 2 list the gaps · 3 write the requirements · 4 write the workflows |
| **Design** | 5 data and migration · 6 shared modules it needs · 7 rights and plans · 8 interface of the server · 9 website · 10 phone app · 11 conditions for acceptance |
| **Ask** | 12 the owner approves the scope |
| **Build** | 13 server · 14 database · 15 website · 16 phone app |
| **Test** | 17 units and joined parts · 18 browser · 19 rights and separation of businesses · 20 books and stock · 21 all earlier modules · 22 style, types, builds · 23 repair every failure |
| **Hand over** | 24 test report · 25 tracker · 26 ask for acceptance |

After acceptance come separate approvals: merge, change of the live database, publishing. A function is `VERIFIED_IN_PRODUCTION` only after somebody saw it work there.
