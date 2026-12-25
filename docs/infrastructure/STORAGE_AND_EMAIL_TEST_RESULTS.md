# Files and email: test results

Run on 24 December 2026 on a development computer, with made-up businesses and a throw-away PostgreSQL 18. **No mail left the computer.** The real bucket and Neon were used only later that day, as described under [real services](#real-services). Brevo and Render were not used.

## Results

| Suite | Result |
|---|---|
| API, all files | **741 passed, 2 failed, 2 skipped.** Both failures explained below; those files then passed (54 of 54) |
| Browser, all files | **72 passed, 1 failed.** Explained below; the file then passed (7 of 7) |
| Website, units | 86 passed |
| Phone app, units | 202 passed |
| Types: API, website, phone app | No errors |
| Code style of all changed files | No errors |
| Links in 198 documents | None broken |
| Keys in the changes | None found |

The 2 skipped tests need Redis, which is not part of this setup.

**The failures:**

- *New password for an address with two businesses:* the test expected the names of the businesses in the mail. An address that is not confirmed is no longer told them. The test now confirms the address first.
- *Commands of Brevo's template language:* the test was added while the suite was already running with the older code.
- *One address for each public page:* the small web server used for this test did not find `/privacy`. Corrected in that server; the website was right.
- *On GitHub, first run:* 743 passed, 1 failed. The test for the flood of support mails waited a fixed 0.1 seconds, too short for that slower machine. It now waits for the result, and passed twice on a computer under heavy load.

## What was asked for, and where it is tested

| Files | Test |
|---|---|
| Adding, opening, deleting, with and without the right | `storage-security` |
| Another business, forged and expired links, person or business switched off | `storage-mail-attacks` |
| Wrong type, wrong contents, too large, long names | `storage-security` |
| Bucket away, slow or refusing; downloads left half way | `storage-security` |
| One person cannot take all places | `storage-mail-attacks` |
| Right taken away after the link was made | `storage-mail-attacks` |

| Email | Test |
|---|---|
| Brevo's answers: accepted, wrong key, no credits, too busy, away, too slow | `system-mail` |
| Tries, giving up, and never twice for one event, also at the same moment | `system-mail` |
| A mail that fails does not undo the business transaction | `system-mail` |
| All 23 messages: text, page, no contents from outside | `system-mail` |
| Trial, invoice, overdue, suspended, closure: each once | `system-mail` |
| No address, text or link in the record | `system-mail` |
| Floods of registrations, alerts, closures and support requests | `storage-mail-attacks` |
| The console page, in the browser | `platform.spec.ts` |

All in `apps/api/test/`, the last one in `tests/e2e/`.

## Database change, rehearsed

A database with the old structure and 27 demo businesses was backed up, then changed with the same script that will be used for Neon. Afterwards every existing table matched the backup in number of rows and contents, and the check of access rules found nothing missing.

## Real services

| What | Result |
|---|---|
| Sevalla: save, read, delete one small file; ask without a key | Passed; closed without a key |
| Neon: backup, restore elsewhere, compare, new table, compare again | Passed, [details](STORAGE_AND_EMAIL_IMPLEMENTATION_REPORT.md#database-change) |
| DNS for Brevo: code, two DKIM records, link subdomain | Present and answering |

## Not tested

| What | How it will be |
|---|---|
| A real mail through Brevo, its signature and its arrival | Staff console → Email → **Send me a test**, from Render, once the domain is authenticated. Not from this computer: Brevo would learn its address as a trusted one |
| That Brevo does not send the same id twice | With that first mail |
| Mail on real phones and in Outlook | With the first mails. The look was checked in a browser at 640 and 360 pixels |
| Several API servers at once | Not planned on the free plan. The limits for downloads, uploads and registrations count for each server |
