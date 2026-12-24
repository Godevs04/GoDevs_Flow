# 02 · Google Play eligibility

**Status: Blocked until Google answers.** The owner is keeping the Personal account for now. The Play Console was not opened: no access was provided.

## 1. Is a Personal account allowed?

Google asks for an **Organisation** account for "Health apps, such as medical apps" and for financial products. GoDevsFlow has clinic and pharmacy modules that hold patient and prescription records. Google could see that as a health app.

| Option | Effect |
|---|---|
| **Use an Organisation account (safest)** | Fits the whole product. Needs a registered legal entity and a D-U-N-S number |
| **Keep the Personal account and ask Google first (current plan)** | May be refused, and takes time |
| Publish without the clinic and pharmacy features | The app must then hide them for every business. Not built |

**Next step:** before creating the app, ask Play Console support:

> Our app is billing, stock and accounting software for businesses. Some customers are pharmacies, and a pharmacy bill can record the patient, doctor and prescription. The app gives no medical advice. Can a Personal account publish it, or do we need an Organisation account?

Answer every declaration truthfully, whatever the reply. Hiding the health features from Google risks losing the account. If Google refuses, either move to an Organisation account or remove those features from the Android app.

A package name stays with the account that first uploads it, unless the app is transferred.

## 2. Closed testing

If the Personal account was created after 13 November 2023, Google requires a closed test before production: at least **12 testers**, opted in for **14 days in a row**. Then you apply for production access and describe what you learned.

| Item | Status |
|---|---|
| Account creation date | Unknown. Owner to check in Play Console |
| Testers | None recruited |
| Closed test | Not started |

Testers must be real people who use the app. Do not use bought or invented testers.

## 3. Package name

`com.godevsflow.app` has no public listing. That does not prove it is free; only creating the app in Play Console does.
