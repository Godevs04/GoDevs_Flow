# Risk register

| # | Risk | Likelihood | Effect | What is done |
|---|---|---|---|---|
| 1 | The same delivery is posted twice after a lost reply | Medium | High | Request and key saved on the phone before sending; the server keeps one receipt per key |
| 2 | Someone enters the same delivery again on another phone or on the web | Low | High | **Closed for the known cases.** The server refuses it and asks. Remaining: two entries with two different, wrongly typed bill numbers and different counts look like two deliveries |
| 3 | A quantity is entered in pieces instead of cases | Medium | High | The unit is written beside every quantity, and the review shows both |
| 4 | Hiding costs breaks a web screen that used them | Medium | Medium | Those screens were listed, and their roles still receive costs |
| 5 | Older phone apps meet the new rules | Low | Medium | Only additions and clearer refusals. No field was renamed |
| 6 | A photo reveals a location or a private document | Low | Medium | Location data removed; links are signed and expire; file type checked by content |
| 7 | Storage grows with photos | Medium | Low | Shrunk before sending. One photo per item. Per receipt 6 photos of up to 5 MB, and 2 GB per business without the Documents module |
| 8 | Camera scanning is poor on real phones | Medium | Medium | Typing always possible. Needs a test on real phones |
| 9 | Android behaves differently | Medium | High | **Open.** Never built or run |
| 10 | Migration on production | Low | High | Additions only. Backup, restore, migration and recovery were rehearsed on a copy of the local database; production needs its own backup and rehearsal |
| 11 | The work since commit `979ddf4` exists on one computer only, and the checks on GitHub are red until it is pushed | Medium | High | **Open.** Needs the owner's permission to commit and push |
| 12 | Someone confirms "another delivery" without looking | Medium | High | A reason is required and kept in the audit log with the receipts it was compared with. See decision M8 |
| 13 | A search in a very large catalogue gets slow with many users | Low | Medium | 50,000 items: about 0.1 s per search on this computer. Row-level security prevents the use of a text index, so each search reads the business's items. Measure on the production server |
| 14 | A stock count of more than 2,000 items | Medium | Medium | **Closed.** The server says how many items there are, and the shop counts by category or in parts |
| 15 | Packages on a salon client's page | Low | Low | **Open.** They show the bill number of another branch |
| 16 | TeamGoDevs staff sign-in: after five wrong passwords a real email gets another answer than an unknown one, and stays locked for 15 minutes | Low | Low | **Open.** Limited to 30 tries in 15 minutes per address, and two-step sign-in is required |
