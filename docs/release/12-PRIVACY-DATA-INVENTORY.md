# 12 · Privacy data inventory

Based on the code on 23 December 2026. The owner is responsible for the final answers. Have a lawyer read the privacy policy and terms before they go online.

## What the app handles

| Data | Apple type | Google type | Why | Optional |
|---|---|---|---|---|
| Name, email, phone, address of users, customers and staff | Contact info | Personal info | Accounts, bills, staff records | Partly |
| User ID | Identifiers | Personal info: user IDs | Sign-in | No |
| Patient, doctor and prescription on a pharmacy bill | Health | Health info | Legal record of the sale | Only pharmacies |
| Bills, purchases, expenses, balances | Purchase history, other financial info | Financial info | The business's books | No |
| Staff bank details and pay | Payment info | Financial info | Payroll. Entered on the web; sent to the app only for people with payroll access, and never shown there | Yes |
| Documents opened in the app, and PDF files sent to support | Other user content | Files and docs | Business records; answering the request | Yes |
| Pictures of items, supplier bills and for help requests that a person takes or chooses | Photos or videos | Photos | Shown with the item; kept with the goods receipt or the request | Yes |
| Requests, chats and call bookings sent to GoDevsFlow support, with the phone number for a call | Customer support | Messages: other in-app messages | Answering the request | Yes |
| IP address, app type, sign-in time | Other data | Other | Security | No |

**For every row:** linked to the person, used only to run the app, not used for tracking, encrypted in transit.

**Shared with others:** none by the app. Companies that host the service act for TeamGoDevs. List them here when chosen.

**Pictures:** the app makes them smaller before sending, which also removes the place and time stored inside them. Checked on 23 December 2026 on the file the server received. A supplier's bill can show names and amounts, so it opens only for people who may view documents.

**Not collected:** location, contacts, microphone, the rest of the photo library, advertising ID, analytics, crash reports. Words typed into a search are not kept, also not in the server's log. Barcodes are read on the phone and that picture is not sent. Face ID and fingerprints never leave it.

## App Store Connect: tick exactly these 14

Name, Email Address, Phone Number, Physical Address, Other User Contact Info, Health, Payment Info, Other Financial Info, Photos or Videos, Customer Support, Other User Content, User ID, Purchase History, Other Data Types.

For each one: **App Functionality** only, linked to the user **Yes**, used for tracking **No**.

Leave these out, because the app does not collect them: Contacts (the phone's address book), Search History, Emails or Text Messages, Credit Info, Product Interaction, Other Usage Data, Performance Data. The page must not show "Data Used to Track You".

**Content rights:** No third-party content. The app shows only what a business enters itself.

## Deleting data

| Request | Who | What happens |
|---|---|---|
| Delete my account | Any staff member, in the app or on the web | Name, email, phone, password, roles, alerts and sessions are erased at once. The business keeps its records, change log and staff file, which may show the name |
| Close the business | Owner only, in the app or on the web | Everything works for 30 days and the owner can cancel. Then an operator erases all records, files and logins |
| Remove an employee | Business administrator | Access ends. The business keeps the record |
| Cancel the subscription | Owner, on the web | Nothing is deleted |

After closure TeamGoDevs keeps its own invoices, payments and platform log for that business, and the request itself. The privacy policy says so.

## Work this needs from TeamGoDevs

- **Each week:** run `pnpm --filter @godevsflow/api accounts:purge` to list closures, then again with `--confirm <reference>` for each one marked READY. It is not automatic. The billing email gets one message when the 30 days of a business are over. If nobody acts on it, the promise in the privacy policy is broken.
- **Backups:** the policy says old backups are overwritten. Set a retention period when hosting is chosen.
- **Email:** someone must read `hi@godevsflow.com` and the billing email.
- **Law:** confirm the terms, the business's legal name and address, and the grievance contact required in India.
