# Uploaded files in the Sevalla bucket: what was checked

For the owner and developers. Checked in the code and on the providers' pages on 24 December 2026.

## In short

- **The connection to the bucket was already built and stays as it is.** It fits Sevalla without new code: Sevalla's buckets are Cloudflare R2 and speak the same language as Amazon S3.
- **Six faults were found and repaired.** The worst: 50 downloads that people left half way blocked all files until the API was restarted. Item photos in a list are exactly such downloads.
- **Nothing was tested against the real bucket.** Its address and two keys are not entered yet. All tests used a stand-in on our own computer.
- Files are private. They are opened only through our API, which checks the business, the branch and the right of the person. The website and the phone app never receive a key of the bucket.
- **The bucket has no second copy.** Our backup does not include it, and a deleted bucket cannot be brought back. This needs a decision before customers store real bills.
- Warranty documents do not exist as a kind of their own.

## What works, and how sure we are

| State | What |
|---|---|
| **Works and tested** | Rights, separation of businesses, allowed types, size, names, records. These do not depend on the provider |
| **Works, tested only with a stand-in** | Saving, reading and deleting in a bucket; a bucket that is silent, refuses, is overloaded or does not exist. The real S3 program library spoke with a small server on our computer |
| **Not tested** | The real bucket, its keys, its speed from Render, and use of memory with many large files at once |
| **Missing** | A second copy of the bucket, a virus check, a tool that finds files without a record, a limit on storage in the plans |
| **Needs the owner** | See [below](#for-the-owner) |

## Settings of the bucket

Bucket `godevsflow-storage-6qgmr`. Sources: Sevalla on [connecting](https://docs.sevalla.com/object-storage/connect) and [settings](https://docs.sevalla.com/object-storage/settings), Cloudflare on [S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/).

| Topic | Right value | In our code |
|---|---|---|
| Address, `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | Taken from the setting. Without it uploads are refused and the log says so. Until 28 December 2026 the client then went to Amazon |
| Region, `S3_REGION` | `auto`. R2 also accepts `us-east-1` | `auto` is also the default since 28 December 2026 |
| Bucket, `S3_BUCKET` | The **bucket name**, not the display name | Taken from the setting |
| Bucket in the address or in the path | [Cloudflare's own example](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/) has it in the address | The same. Leave `S3_FORCE_PATH_STYLE` at `0` |
| Extra checksums | Sevalla advises to send them only when required | **Now set so.** The signature already covers the SHA-256 of each file |
| Public access | **Off.** On, it makes every file readable for anyone with its address | We never need it. The code cannot see or change it: check it on Sevalla's page |
| Browser access (CORS) | **No rule.** Browsers never talk to the bucket | Nothing to do |
| Encryption | [Always on at Cloudflare](https://developers.cloudflare.com/r2/reference/data-security/) | Nothing to do |
| What the keys can do | Read, write, list and delete files in this one bucket, and nothing else | They exist only in the settings of the API |
| Changing the keys | "Roll keys". The old ones can work for up to 7 days more | Enter the new keys on Render, restart, test one upload |

**Keys do not leave the server.** A search of the website, the phone app and the shared code found no name of a setting and no address of the bucket. The keys of files are not sent out either.

## Faults found and repaired

| # | Weight | Fault | Proof | Now |
|---|---|---|---|---|
| 1 | **High** | A download left half way kept its connection to the bucket. There are 50. After that, nobody could open or save a file until a restart | 50 such downloads; the next request had no answer after 10 seconds | The connection is given back at once |
| 2 | **High** | No time limit. A bucket that takes a call and never answers held the request without end | No answer after 60 seconds | At most 15 seconds for each step, retries included |
| 3 | Medium | Bill photos and support files were sent to the bucket while a database connection was held. There are 10 on Render: a slow bucket could have stopped billing | Read in the code; a test now watches it | The file is sent first, the database is asked before and after |
| 4 | Medium | When the bucket failed, people read only "Something went wrong on our side". A wrong bucket name even looked like "photo not found" | Test | "File storage is not answering at the moment. Please try again in a few minutes." (status 503). The cause is in the log |
| 5 | Medium | A photo that was already saved or removed was reported as failed when the old file could not be deleted. A clear reason, such as "6 pictures at most", could be replaced by an error of the bucket | Test | The result or the real reason is shown. The leftover file is named in the log |
| 6 | Low | Several photos of one item sent at the same moment left files that belonged to nothing | 5 photos at once left 4 files instead of 1 | One after another; one file stays |

Also repaired: a file name of more than 160 characters lost its ending and was refused as a wrong type.

**One part is not repaired yet:** downloads of finished exports still use the old way (`apps/api/src/modules/jobs/jobs.routes.ts`, lines 117 to 122). Their connections now come back after about a minute (measured: 63 seconds) instead of never.

## Which files exist

| Kind | Exists | Where | Who may see it |
|---|---|---|---|
| Item photos | **Yes** | One photo for each item, web and phone | Anyone in the business who may see items. The link works for 12 to 24 hours for whoever has it |
| Customer documents | **Yes**, needs the Documents module | Page of the customer | `crm.customer.view` and the right to documents |
| Supplier documents | **Yes**, needs the Documents module | Page of the supplier | `purchasing.supplier.view` and the right to documents |
| Photos of supplier bills | **Yes, in every plan with purchasing** | Goods receipt, web and phone | `purchasing.receipt.view`, in the branch of the receipt |
| Warranty documents | **No** | Warranty is only a number of months and an end date. Until then: attach the file to the item, customer or bill | |
| Business documents | **Yes**, needs the Documents module | Library with folders and versions | The right to documents. **No limit by branch:** a library file belongs to the whole business |
| Support files | **Yes** | Messages to support, web and phone | The writer, people who see all conversations, and our support team. Each opening by our team is recorded |
| Also | **Yes** | Sales bills, employees, expense claims, projects, online orders; finished exports | As their record; an export only for the person who started it |

**Phone app:** it adds item photos, bill photos and support files, and opens documents. Adding files to customers, suppliers, sales bills and employees exists only on the website.

## Rules

| Topic | Rule | Where |
|---|---|---|
| Size | 10 MB; bill photos and support files 5 MB. R2 itself takes [up to 5 GiB in one upload](https://developers.cloudflare.com/r2/platform/limits/) | `documents/sniff.ts`, `config.ts`, `shared/src/support.ts` |
| Types | PDF, PNG, JPEG, WebP, text, CSV, Word, Excel. Photos: only the three picture types. Support: pictures and PDF | `documents/sniff.ts` |
| Contents | The type, the ending of the name and the first bytes must agree. A web page called `photo.png` is refused | `documents/sniff.ts` |
| Name in the bucket | Business, year, 32 random characters. Never the name people chose, so it cannot lead to another place | `documents/storage.ts` |
| Download | Always saved, never shown as a page: `attachment`, `nosniff`, `no-store`, and a policy that lets nothing run. Item photos are shown as pictures and kept for 12 hours by the browser | `documents/download.ts`, `catalog/photo.ts` |
| Links | Signed by us, 5 minutes, for one file and one person. Checked again when opened: business active, person active, file not deleted. Each document download is recorded | `documents/documents.routes.ts` |
| Separation of businesses | Every question is limited to the business in the code **and** by the database itself | `db/client.ts`, `prisma/rls.sql` |
| Branches | A file follows the branch of its record. Customers, suppliers and items have no branch, so neither do their files | `documents/documents.routes.ts` |
| Deleting a document | Needs `documents.document.delete`. The file is hidden and **kept** for the history, until the business is closed and erased | same |
| Deleting a bill photo | The person who added it, the owner, or someone with the right to delete documents. Kept as well | `purchasing/receipt-files.routes.ts` |
| Deleting an item photo | Needs `catalog.product.edit`. Really deleted | `catalog/photo.ts` |
| Exports | Really deleted, about an hour after their 24 hours end | `jobs/runs.service.ts` |

**What is recorded:** key, name, type, size, SHA-256, business, uploader, time; for documents also the kind, the record, the branch and each version. Item photos keep only key, type and size; who changed them is in the audit log.

**Limits on the amount:** 6 photos on one goods receipt and 2,048 MB of them for each business without the Documents module; 5 files on one support message and 200 MB for each business. For everything else the plans can set a limit (`storage.files_mb`), but **Starter and Growth have none**. One business could therefore cause any cost.

**Leftover files:** when a record is refused or fails, its file is deleted again. If that also fails, the log says `file storage failed` with `"step":"remove"` and the key. A server that stops at the wrong moment can still leave a file. No tool compares the bucket with the database yet; such a file costs a little and is visible to nobody.

## Files go through our API, and why that stays

There are **no direct ("presigned") links to the bucket**, so a test of expired ones does not apply. Our own links do expire, and that is tested.

| | Through our API (today) | Direct links to the bucket |
|---|---|---|
| Contents checked before saving | Yes | No, only afterwards |
| A deleted file or a blocked person | Works no more at once | The link works until it expires |
| Each download recorded | Yes | Only that a link was given |
| Needs a new library and CORS rules | No | Yes |
| Data that Render counts | Twice: to the bucket, and at every opening | None |

**What it costs on Render Free:**

- **Outgoing data, 5 GB a month.** [Render counts answers to browsers and also what the API sends to other services](https://render.com/docs/outbound-bandwidth). A file of 10 MB uses 10 MB when it is saved and 10 MB each time it is opened: about 500 such transfers a month in all. Photos are made smaller on the phone and in the browser first.
- **Memory, 512 MB.** An upload is held in memory as a whole. The API needs about 330 MB, so by calculation about 18 uploads of 10 MB at once would fill the rest. Not measured. Downloads pass through in small pieces.

That is enough for tests with a few people. If Render shows more than 3.5 GB a month, direct links **for downloads only**, given out after today's checks and valid for one minute, are the next step.

## Cost

[Sevalla's prices](https://docs.sevalla.com/billing/pricing), read on 24 December 2026:

| Item | Price |
|---|---|
| Stored files | **0.02 US dollars for each GB and month. No free allowance.** 10 GB cost 0.20 dollars a month |
| Saving, opening, listing, outgoing data | Free |
| Card | Required |

New companies get [20 dollars that expire](https://docs.sevalla.com/billing/overview) after one to two months. Deleted documents are kept, so they keep costing.

## Tests

`apps/api/test/storage-security.test.ts`, 18 tests, all passed. Together with eleven neighbouring test files: 164 passed, 1 skipped (it needs Redis), four times in a row.

One run before that had 3 failures with status 500, in tests that send several requests at once, while another set of tests used the same database server. They did not come back. The likely cause is that server's limit of 100 connections, but this was not proven.

| Question | Tested |
|---|---|
| Saving with and without the right, without signing in, from another business or branch | Yes, for four ways of saving |
| Opening with and without the right, an old link, a link that names another business | Yes |
| Deleting with and without the right | Yes |
| Wrong type, contents that do not match the name, too large, empty | Yes. Nothing reaches the bucket |
| Bucket silent, refuses, missing, overloaded | Yes. A readable message, no record left |
| Address, region and signature for R2 | Yes, on the prepared request, which was not sent |
| Expired presigned link | Does not apply: there are none |
| The real bucket | **No** |

## For the owner

**To do**

1. Enter `S3_ENDPOINT`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in Render, not in a chat or an email. Set `S3_REGION` to `auto` and `S3_BUCKET` to `godevsflow-storage-6qgmr`.
2. On Sevalla's page of the bucket: public access **off**, no CORS rule.
3. Then test with one harmless picture: save it, open it, replace it, remove it.

**To decide**

| Question | Our advice |
|---|---|
| Second copy of the bucket? R2 [keeps no old versions](https://developers.cloudflare.com/r2/api/s3/api/) over S3, and [a deleted bucket is gone](https://docs.sevalla.com/object-storage/settings) | Yes, before the first paying customer: a daily copy to another place |
| A limit on storage for each plan? | Yes. The function exists; only numbers are missing |
| How long are deleted documents kept? | Decide with your accountant. Today: until the business is closed |
| Warranty documents as a kind of their own? | Not needed for the trial |
| Virus check? | Not for the trial. Files are never run or shown as a page by us, but a colleague could download a bad one |

## For developers

- `documents/storage.ts` is the only file that knows S3. Amazon S3 on AWS would need other settings, no other code: `S3_ENDPOINT=https://s3.<region>.amazonaws.com`, the region, and no keys, because the role of the server gives access.
- `storage()` turns every failure into `StorageUnavailable` (503) and logs step, key, name and status, never the request. Use `discard(key)` for a file no record names, and `sendStream` for every download.
- Send the file **before** opening a transaction.
- A job that meets `StorageUnavailable` is not tried a second time, because `runs.service.ts` treats it as a final answer.
