# Files and email: independent security review

For the owner and the developers of GoDevsFlow. Checked on 24 December 2026 in the uncommitted work on the branch `phase-6/launch`.

The reviewer did not write this code and changed none of it. **Shown** means: an attack was run against the API on this computer, with a stand-in for the mail service and the bucket. **Read** means: found in the code only. No real mail was sent, and Brevo, Sevalla, Neon and Render were not used.

> **State after the repairs, 24 December 2026.** The rest of this document describes what the reviewer found *before* them. The repairs were made by the developer, not by the reviewer, and each has a test in `apps/api/test/storage-mail-attacks.test.ts`.
>
> | # | State | What was done, or why not |
> |---|---|---|
> | 1 | **Repaired** | Alerts go only to confirmed addresses. A person whose alert was held back is asked in the app to confirm. One business gets a sixth of the daily allowance (50 of 300). The subject stays the business's own text: its receivers have confirmed, and an alert must say what happened |
> | 2 | **Repaired** | 10 mails a day to an address nobody confirmed; all such mails together get a third of the allowance; 10 registrations an hour for each internet address (`REGISTER_RATE_LIMIT`). Mails to confirmed people and about payments are not held back. The address is counted by a keyed fingerprint |
> | 3 | **Repaired** | Once a day for each business, only to a confirmed address |
> | 4 | **Repaired for mail** | 30 hints a day about one business. The requests themselves are not limited further: they show in the console |
> | 5 | **Repaired in the main** | Reading and saving have separate connections, so slow readers never stop saving. 8 downloads at once for each internet address, 40 in all, 5 minutes at most. People at five or more addresses could still make other downloads wait |
> | 6 | **Partly** | 4 uploads at once for each internet address, 12 in all, to protect the memory. **Open, owner:** a storage limit for each plan. Exports are not counted yet |
> | 7 | **Repaired** | Confirmed accounts first |
> | 8 | **Repaired** | A password that fits one business is no mistake for the other |
> | 9 | **Repaired** | An address that is not confirmed is never told a business name |
> | 10 | **Repaired** | The right is checked again when a document link is opened. File links are no longer in the log |
> | 11 | **Open, owner** | How long alert addresses, website enquiries and closed businesses are kept is a decision about data. Nothing is deleted until it is made |
> | 12 | **Repaired** | The database has a rule for `system_mails` |
> | 13 | **Open** | Older than this work, low. The pause after five wrong passwords stays |
> | – | **Repaired** | Double braces in a business's text are defused, so Brevo cannot read them as commands |

## In short

- **The separation of businesses holds.** No way was found to open, change or delete a file of another business.
- **The weak side is sending mail.** Anybody with a free trial can make us send a text of their choice to a stranger, and anybody at all can use up the day's 300 mails.
- **Repair findings 1 and 2 before real mail is switched on.** Findings 3 to 6 before the public launch.

| # | Severity | Finding | Proof |
|---|---|---|---|
| 1 | **High** | A trial business can send its own text and web address to any stranger, in our name | Shown |
| 2 | **High** | Our own mails have no upper limit: a stranger can use up the day's allowance, and one address can be flooded | Shown |
| 3 | Medium | Asking to close a business and cancelling, again and again, sends two mails each time | Shown |
| 4 | Medium | Support requests and calls in a loop flood the support mailbox and use the allowance | Shown |
| 5 | Medium | 50 slow downloads stop all files for all businesses | Shown |
| 6 | Medium | One business can fill the bucket; finished exports are not counted at all | Read |
| 7 | Low | Ten false registrations with an address stop later accounts of that address from getting a new password | Shown |
| 8 | Low | A person with two businesses gets a false "wrong password" warning, and the second account is locked | Shown |
| 9 | Low | The check for harmless business names can be passed | Shown |
| 10 | Low | A download link works up to 5 minutes after the right was taken away; links are written to the log | Shown / Read |
| 11 | Low | Addresses of alerts and of website enquiries are kept without end; a closed business is erased only by hand | Read |
| 12 | Low | `system_mails` has no protection by the database itself | Shown |
| 13 | Low | The sign-in answer shows whether an address is known (older than this work) | Shown |

## Findings

### 1. High: our mail can carry a stranger's text to anybody

- **Where:** `apps/api/src/modules/customization/notify.service.ts:41` picks the receivers and `:87` plans the mail, without asking whether the address was confirmed. The text comes from the business: name of a form (`customization.routes.ts:207`), message of a workflow (`workflow.service.ts:95`).
- **How it is used:** register for a trial, add a "colleague" with the victim's address, set an alert by email, name a form "Your parcel is held, pay at …" and submit it. In the test 25 submissions gave 25 mails to an address that never agreed. The subject was the attacker's text with a web address.
- **Harm:** phishing that is signed for `godevsflow.com`. Our domain and the Brevo account can be blocked. The plan's limit counts only *active* users (`core/limits.ts:7`, read), so switching one off and adding the next reaches ever new victims. The only brake is the shared limit of 200 alerts a day.
- **Fix:** send alerts only to people with `emailVerifiedAt`; otherwise record "address not confirmed". Give staff a way to confirm. Add a limit for each business and day (for example 50). In mails use a fixed subject ("New notice from your business") and take out web addresses from the business's text.

### 2. High: nothing limits our own mails

- **Where:** `platform/system-mail.ts:32` sends without looking at an allowance; `MAIL_DAILY_LIMIT` holds back only alerts (`notify.service.ts:117-121`). The three mails an hour are counted for each *account*, not each *address* (`core/account-links.service.ts:36`).
- **How it is used:** 12 registrations with one address gave 12 mails to it. Three requests for a new password then gave 30, because ten accounts get three each. With the limit set to 3, six registrations still sent 6 mails. One internet address may try 30 times in 15 minutes, so the 300 mails of the free plan are gone in about two and a half hours, faster from several addresses.
- **Harm:** nobody can choose a new password or gets payment mails for the rest of the day. A stranger's mailbox is flooded.
- **Fix:** count mails for each address (store a keyed hash of it in `system_mails`): at most 3 confirmations and 3 password mails an hour, and about 10 mails a day to an address that is not confirmed. Allow about 5 registrations an hour for each internet address. Keep the last part of the allowance for password and payment mails, so confirmations stop first. Raise an alarm at 80 %.

### 3. Medium: closing and cancelling in a loop

- **Where:** `core/account.routes.ts:52` and `:60`. The key against doubles holds the reference, which is new each time (`platform/mail-templates.ts:59`); the cancel mail has no key.
- **How it is used:** 10 rounds gave 20 mails. The receiver is the address of the account, which may be a stranger's who never confirmed. Limit: 30 rounds, 60 mails, in 15 minutes.
- **Fix:** use one key for each business and day for both mails, and send them only to a confirmed address.

### 4. Medium: support in a loop

- **Where:** `support/support.routes.ts:120`, `:157`, `:230`, `:245`. Only *open* requests and calls are limited.
- **How it is used:** open a ticket, mark it solved, repeat: 30 rounds gave 30 mails to the support mailbox. Book a call and cancel it: 10 rounds gave 20 mails. Any trial account can do this at 600 requests a minute.
- **Fix:** at most 10 new requests and 5 bookings for each business and day. Put mails to the support mailbox together: one in 10 minutes for each business.

### 5. Medium: slow downloads stop all files

- **Where:** `documents/storage.ts:133`. The connection to the bucket has 50 places, shared by all. The repair in `documents/download.ts` frees a place when somebody *leaves*, not when somebody stays and reads slowly.
- **How it is used:** upload a photo of 10 MB in a trial, open its link 50 times and read almost nothing. The link needs no sign-in and works for 12 to 24 hours. In the test the next file operation failed with "File storage is not answering". It worked again as soon as the readers left.
- **Harm:** no uploads and downloads for any business while it lasts. Sales go on.
- **Fix:** end a download that takes longer than about 60 seconds in all; allow 5 at once for each internet address and 10 for each business; use a separate connection pool for downloads, so that uploads go on. Refuse item photos above 2 MB.

### 6. Medium: one business can fill the bucket and the memory

- **Where:** Starter and Growth have no limit (`packages/shared/src/entitlements/index.ts:140`, `:143`). `documents/room.ts:8` counts documents and item photos, but neither exports (`jobs/runs.service.ts:117-121`) nor support files (these have their own 200 MB).
- **How it is used:** upload in a loop, or start exports in a loop. Only five may run at once; how many are kept for 24 hours is not limited. Each upload is held in memory as a whole (10 MB), also when it is refused afterwards.
- **Fix:** set `storage.files_mb` for every plan, a small one for trials. Count exports, and keep at most 20 for each person. Allow 2 uploads at once for each business.

### 7. Low: false registrations block a new password

- **Where:** `core/account-links.service.ts:61`, the ten *oldest* accounts of an address.
- **How it is used:** ten false registrations came first, then the real one. A request for a new password sent 10 mails and none for the real business.
- **Fix:** confirmed accounts first, then the last used. Better: one mail that lists the businesses. Delete accounts that were never confirmed and never used after 30 days.

### 8. Low: false warning for people with two businesses

- **Where:** `core/auth.routes.ts:118-131`. A password that is right for one business counts as wrong for the other one of the same person.
- **Shown:** five *correct* sign-ins to the first business locked the second for 15 minutes. The new mail told the person that somebody had entered a wrong password five times.
- **Fix:** count a failure only when the password fits none of the accounts.

### 9. Low: names that pass the check

- **Where:** `platform/mail-templates.ts:31-34`, used in the mail for a new password.
- **Shown:** `evil.com` and a plain phone number are held back. A web address with another kind of full stop (`evil。com`) or an Indian ending, a number in Hindi digits and `98(40)01(23)45` pass.
- **Fix:** do not name the business at all to an address that is not confirmed.

### 10. Low: links outlive the right

- **Where:** `documents/documents.routes.ts:321-337`. The person and the business are checked again, the *right* is not. Shown: after a change of role a new link was refused (403), the old one still opened (200) until its 5 minutes ended. A person who is switched off is refused at once.
- The log of requests holds the full address (`app.ts:80`), and with it links that still work: 5 minutes for documents and exports, up to 24 hours for photos.
- **Fix:** check the right again when the link is opened, or accept the 5 minutes. Replace the last part of `/files/`, `/images/` and `/job-files/` in the log.

### 11. Low: what is kept, and for how long

| Data | Kept | After the person is deleted | After the business is erased |
|---|---|---|---|
| `system_mails`: ids, kind, result. No address, no text | 90 days | Stays up to 90 days, id only | Deleted |
| `notification_deliveries.to`: **address or phone number** of alerts | **Without end** | Deleted | Deleted |
| Website enquiries: name, address, phone, text | **Without end** | – | – |
| Removed documents and bill photos | Until the business is erased | Stay with the business | Deleted |
| Exports | About 25 hours | The same | Deleted |

- A closed business is **not erased by itself**. Somebody must run `accounts:purge` (`src/scripts/purge-closed.ts`), although our mail says that the data "will be erased after" the date.
- Erasing deletes the files that the database knows (`core/purge.service.ts:40-45`). A file left over from a crash stays in the bucket.
- What Brevo keeps is outside our code.
- **Fix:** empty `to` after 90 days; delete enquiries after 12 months; remind staff in the console of closures that are due; when erasing, also delete everything in the bucket below the id of the business.

### 12. Low: `system_mails` relies on the code alone

- **Where:** `prisma/rls.sql:35-45` protects only tables whose `organizationId` may not be empty.
- **Shown:** a query that runs as business A can read a row of business B. **No route does this today:** only `platform/system-mail.ts` uses the table. A row holds no address, text or link.
- **Fix:** add a rule by hand in `rls.sql`: a business may add rows, and only `app.bypass` may read or change them; run `claim`, `note` and the report through `withoutTenant(...)`.

### 13. Low: known addresses can be told apart at sign-in

- **Where:** `core/auth.routes.ts:134-137`, older than this work.
- **Shown:** after five wrong passwords a known address answers 429, an unknown one always 401.
- **Fix:** give the same answer in both cases; the mail about the pause informs the real person.

## Checked and found sound

| Question | Result |
|---|---|
| Keys in the website, phone app, git | No name of a mail or storage setting in `apps/web/src`, the built website, `apps/mobile` or `packages`. No key-shaped value in git, its history or the new files. Only `.env.example` files are in git (Read) |
| Keys in answers, logs, database | Brevo's and the bucket's own error texts are not passed on. The request with the signature is not logged (Read) |
| Links for confirmation and a new password | 256 random bits; only the SHA-256 is stored; 3 days and 1 hour; the password link works once, also for two requests at once; it dies when the address changes; all sessions end (Read; existing tests cover it) |
| Address in the link | From the settings, never from the request (Shown with a forged host) |
| Forgotten password shows whether an address is known | No. The answer is sent before the search (Read) |
| Many requests at once | Stay at three mails for one account (Shown) |
| Extra mail headers, HTML in mails | Not possible: one-line subject, everything escaped, no `javascript:` links (Shown) |
| Console page for email | Closed to visitors and businesses. All three staff roles may read it; it shows no address. The test goes only to the person's own address (Shown) |
| Same event told twice | One mail: the key is unique in the database. Razorpay events are stored once (Read; existing tests cover it) |
| A mail that fails | Does not undo or fail a payment or registration (Read; existing tests cover it) |
| Another business with all the right ids | 404 for documents, versions, bill photos, support files, item photos and exports, for reading and writing (Shown) |
| Changed or foreign links; person switched off; business suspended | 404 (Shown) |
| Keys of files, leaving the folder | 128 random bits, chosen by the server; a strict pattern is checked before each use (Read) |
| Dangerous types | HTML and SVG are refused. Type, ending and first bytes must agree. Documents are always a download with `nosniff` and a closed policy (Read; existing tests cover it) |
| Our staff | Can open only files sent to support. Every opening is recorded first (Read) |

The library of documents is **not** limited by branch. This is described in the storage audit and is a product decision.

## Lost mails

A mail waits in memory without Redis. If the server stops between saving a payment and sending, the mail is lost. The console shows it as "lost" after an hour, or not at all when the server stopped before the row was written. This is acceptable for launch, because the invoice is also in the app. It is one more reason for Redis later.

## Could not be checked

- **Whether Brevo honours `idempotencyKey`** as the code sends it. Test it with one real mail sent twice.
- **Whether Brevo treats `{{ … }}` or `{% … %}` in our text as its own commands.** Business texts can contain them. Test it once; if so, escape them.
- **The bucket:** that it is private, and what its keys may do.
- **`TRUST_PROXY` on Render.** Too high, and all limits per internet address in this review can be avoided. Measure it before launch. The limits live in memory: they start again with every restart and would not be shared by two servers.
- The contents of the `.env` files were not opened, on purpose.

## Tests

`apps/api/test/storage-mail-attacks.test.ts`: 8 attacks that must fail, all passing. The findings above are **not** in it, because those attacks succeed today. Add a test with each repair.
