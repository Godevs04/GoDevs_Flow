# Settings for files and email

For the person who fills in the hosting. The names are those the product already used. They are the same on Render and later on AWS EC2: moving means copying them.

**All of them belong to the API only.** Vercel and the phone app need none of them. Values are never written into documents, chats or git.

## Email

| Name | Secret | Value |
|---|---|---|
| `BREVO_API_KEY` | **yes** | Brevo → SMTP & API → **API keys**. Begins with `xkeysib-`. One that begins with `xsmtpsib-` is an SMTP key, and the API refuses to start with it |
| `SMTP_FROM` | no | `GoDevsFlow <hi@godevsflow.com>`, or only the address. The sender for Brevo too, in spite of its name |
| `SMTP_REPLY_TO` | no | Only if answers should go elsewhere |
| `MAIL_DAILY_LIMIT` | no | `300` on Brevo's free plan. Keeps a third for sign-in and payment emails |
| `APP_PUBLIC_URL` | no | `https://godevsflow.com`. Links in emails begin with it |

Leave out when Brevo's API is used: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`. They are for another mail server; if both are filled in, Brevo is used.

## Files (Sevalla R2)

| Name | Secret | Value |
|---|---|---|
| `DOCUMENT_STORAGE` | no | `s3` |
| `S3_BUCKET` | no | The bucket's full name in Sevalla, `godevsflow-storage-6qgmr` |
| `S3_REGION` | no | `auto` |
| `S3_ENDPOINT` | no | Sevalla → Object storage → your bucket → Settings. Begins with `https://` |
| `S3_ACCESS_KEY_ID` | treat as secret | The same page. The **shorter** one, 32 characters |
| `S3_SECRET_ACCESS_KEY` | **yes** | The same page. The **longer** one, 64 characters. Exchanged by mistake, the bucket answers "should be 32" |

## Names from the request, and ours

| Suggested | Used here |
|---|---|
| `BREVO_API_KEY` | the same |
| `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | `SMTP_FROM` holds both |
| `BREVO_REPLY_TO` | `SMTP_REPLY_TO` |
| `R2_…` | `S3_…`. R2 speaks the S3 language, and the names come from there. **Amazon is not used** |

New names were not added where one existed: two names for one thing are filled in differently sooner or later.

## State of `apps/api/.env.prod` on this computer

Checked by name only, on 24 December 2026. The file is ignored by git.

| Name | State |
|---|---|
| `BREVO_API_KEY` | Filled in, and it is an API key |
| `SMTP_FROM` | Filled in |
| `S3_BUCKET`, `S3_REGION` | Filled in |
| `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Filled in and tried with the real bucket |
| `MAIL_DAILY_LIMIT` | `300` |

## After changing a value

Render restarts the API. Then look at `/readyz`, and send yourself a test under staff console → Email.
