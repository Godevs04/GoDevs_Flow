# App identifier

Today: `in.godevsflow.app` on iPhone and Android, with `.dev` and `.staging` for test builds. **Not changed.** The owner decides.

## Recommendation

**Change to `com.godevsflow.app` before the first upload, or keep `in.godevsflow.app` for good.** Both work. Changing is tidier, and today it costs nothing, because nothing was uploaded or registered. After the first upload it is no longer possible: a new identifier would be a new app.

| | Keep `in.godevsflow.app` | Change to `com.godevsflow.app` now |
|---|---|---|
| Technically necessary | No. Stores do not compare the identifier with the website | No |
| Seen by customers | In the Google Play address only | The same |
| Fits the new domain | No | Yes |
| Work | None | One line in the app, the test flows, the documents, a new test build |
| Risk | None | None before the first upload |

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

1. Decide the identifier.
2. Add `associatedDomains: ['applinks:godevsflow.com']` for iPhone and an `intentFilters` entry with `autoVerify` for Android. Only list paths the app has.
3. Publish `/.well-known/apple-app-site-association` (needs the Apple team ID) and `/.well-known/assetlinks.json` (needs the SHA-256 fingerprint of Google Play's signing key).
4. Exclude `/.well-known/` from the rewrite in `vercel.json` if the files are not found.

**Not published now,** because the team ID and fingerprint do not exist yet.
