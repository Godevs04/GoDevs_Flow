# 03 · Apple account review

**Status: Blocked, owner action needed.** App Store Connect was not opened: no access was provided. These findings come from public App Store data.

## 1. The supplied app ID is not GoDevsFlow

Apple's public lookup shows that the app ID supplied for this release belongs to a different app that is already live, with its own bundle identifier. Uploading GoDevsFlow there would replace that app for its users, so the ID is **not** in any file here.

**Action:** create a new app record for GoDevsFlow in App Store Connect, then give its new ID to the release engineer.

## 2. The app identifier

The owner chose **`in.godevsflow.app`** on 23 December 2026, for iOS and Android. The code uses it. Development and staging builds add `.dev` and `.staging`.

It becomes permanent at the first upload. The website moved to `godevsflow.com` on 24 December 2026. Whether the identifier follows is open: see [Mobile identity](../domain-migration/MOBILE_IDENTITY_ASSESSMENT.md).

## 3. Individual or organisation

An Individual account shows its holder's **legal name** as the seller, not TeamGoDevs. To show a company, Apple needs a registered legal entity, a D-U-N-S number, and a website and email on the company's domain. Ask Apple to convert the account; the app can also be transferred later.

## 4. Signing

| Item | Status |
|---|---|
| Apple team | Not verified. Confirm it in the developer account before the first build |
| Certificates and profiles | None on the release computer. EAS can create them once the owner signs in |
| Existing certificates | Not touched. Do not revoke any: another app may depend on them |
