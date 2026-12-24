# Email

Address: `hi@godevsflow.com`. Sender name: **GoDevsFlow**. **Neither the mailbox nor sending is set up.** Until then the product records messages as "not set up" and sends nothing.

## What the product sends

| Message | State |
|---|---|
| Notifications chosen in the product (approvals, reminders, alerts) | Built. Sent by email when a mail account is set up |
| Welcome, email verification, password reset, invitation | **Not built** |
| Subscription notices, payment receipts, support replies | On screen only, no email |

All emails have one look with a common footer. The sender comes from `SMTP_FROM`, links and the website in the footer from `APP_PUBLIC_URL`. Answers go to the sender, or to `SMTP_REPLY_TO` if it is set.

## Setup, in this order

1. Register `godevsflow.com`.
2. Create the mailbox `hi@godevsflow.com` and add the provider's MX records. Send and receive a test message. Decide who reads it.
3. Choose a sending service. It may be the mailbox provider while volumes are small.
4. **SPF:** one TXT record that names every sender, ending in `~all`, later `-all`. Two SPF records make both invalid.
5. **DKIM:** add the key from each provider and switch signing on.
6. **DMARC:** start with `v=DMARC1; p=none; rua=mailto:<mailbox for reports>`. After a few weeks of clean reports use `p=quarantine`, then `p=reject`.
7. Set `BREVO_API_KEY` and `SMTP_FROM` on the server only. See [Email through Brevo](../infrastructure/BREVO_EMAIL_AUDIT.md).
8. Send tests to Gmail, Outlook and Yahoo. Read the headers: SPF, DKIM and DMARC must all pass.
9. Watch bounces and complaints in the sending service. The product does not process them.

## Reputation

- Send little at first. A new domain that sends a lot looks like spam.
- If marketing mail is ever sent, use a subdomain such as `news.godevsflow.com`, so it cannot harm sign-in and billing mail.
- A stopped address must not be mailed again. **This needs development** before email is used at scale.
