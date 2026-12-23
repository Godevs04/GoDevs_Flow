# 02 · Google Play eligibility

**Status: Blocked, owner decision needed.** The Play Console was not opened: no access was provided.

## 1. Is a Personal account allowed?

Google asks for an **Organisation** account for "Health apps, such as medical apps" and for financial products. GoDevsFlow has clinic and pharmacy modules that hold patient and prescription records. Google could see that as a health app.

| Option | Effect |
|---|---|
| **Use an Organisation account (recommended)** | Fits the whole product. Needs a registered legal entity and a D-U-N-S number |
| Keep the Personal account and ask Google first | May be refused, and takes time |
| Publish without the clinic and pharmacy features | The app must then hide them for every business. Not built |

Choose before the first upload. A package name stays with the account that first uploads it, unless the app is transferred.

## 2. Closed testing

If the Personal account was created after 13 November 2023, Google requires a closed test before production: at least **12 testers**, opted in for **14 days in a row**. Then you apply for production access and describe what you learned.

| Item | Status |
|---|---|
| Account creation date | Unknown. Owner to check in Play Console |
| Testers | None recruited |
| Closed test | Not started |

Testers must be real people who use the app. Do not use bought or invented testers.

## 3. Package name

Neither `in.teamgodevs.godevsflow` nor `in.godevsflow.app` has a public listing. That does not prove either is free; only creating the app in Play Console does.
