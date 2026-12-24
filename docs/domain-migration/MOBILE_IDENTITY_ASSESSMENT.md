# App identifier

**`com.godevsflow.app`** on iPhone and Android, decided by the owner on 24 December 2026. Test builds add `.dev` and `.staging`. Before that it was `in.godevsflow.app`.

## Checked before the change, 24 December 2026

| Check | `com.godevsflow.app` | `in.godevsflow.app` |
|---|---|---|
| App Store, India and US (Apple's public lookup) | No app | No app |
| Google Play page | No app | No app |
| Uploaded or registered from this project | No store build was made and no signing key exists | No |

**What this does not prove:** an identifier that somebody has registered without publishing is not visible to others. Only registering it shows that it is free:

1. Apple: Certificates, Identifiers & Profiles → Identifiers → add `com.godevsflow.app`.
2. Google: creating the app in Play Console and uploading the first build fixes the name for good.

Do both with the TeamGoDevs accounts. The Expo tool on the development computer is signed in as **`taatom`**, not `teamgodevs`. Sign in with the right account before the first build, otherwise the project and its signing keys end up in the other one.

## Effect

One line in `app.config.ts`, the phone test flows and the documents. No customer is affected, because nothing was published. Test phones and simulators keep the old test app beside the new one until it is deleted, and people sign in again. The link scheme `godevsflow://` stays.

## If the app had already been published

- **Google Play:** a package name is permanent. Another name is another listing, with new reviews and installs.
- **App Store:** the same for the bundle identifier after the first build is uploaded.
- Installed apps would not update; people would have to install the new one and sign in again.
- Signing keys, push keys and sign-in settings are tied to the identifier and would have to be made again.

## What depends on it here

| Item | State |
|---|---|
| Signing credentials | None made yet. Expo creates them for the identifier at the first store build |
| Push notifications | Not built |
| Google or Apple sign-in | Not used |
| Link scheme `godevsflow://` | Independent of the domain and the identifier |
| Expo build profiles | Use the identifier from `app.config.ts` |

## Links that open the app

The app does not claim website links today. The website sends no links that need the app, so nothing is missing. When they are wanted:

1. Register the identifier.
2. Add `associatedDomains: ['applinks:godevsflow.com']` for iPhone and an `intentFilters` entry with `autoVerify` for Android. Only list paths the app has.
3. Publish `/.well-known/apple-app-site-association` (needs the Apple team ID) and `/.well-known/assetlinks.json` (needs the SHA-256 fingerprint of Google Play's signing key).
4. Exclude `/.well-known/` from the rewrite in `vercel.json` if the files are not found.

**Not published now,** because the team ID and fingerprint do not exist yet.
