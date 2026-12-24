# 08 · Android release guide

Store requirements, checklists and blockers are in [docs/release](../release/README.md).

**Status:** no Android build has been made or tested. The JavaScript bundle for Android builds; the native app has never been compiled.

## Before the first build

1. Install Android Studio, accept the SDK licences, and use Java 17.
2. Confirm that `com.godevsflow.app` is free in Google Play. It cannot be changed after the first upload.
3. Sign in to Expo as `teamgodevs` (`eas login`) and run `eas init` in `apps/mobile`. It prints the project id; add it to `extra.eas.projectId` in `app.config.ts`.
4. The server address is in `eas.json` for `preview` and `production`. Both use `https://api.godevsflow.com`, so test builds work with live data: use a demo business.

## Build

```bash
cd apps/mobile
pnpm android                                        # local development build
eas build --platform android --profile preview      # APK for internal testing
eas build --platform android --profile production   # AAB for Google Play
```

EAS creates and keeps the signing key. Download a backup and store it safely.

## Test before any release

Run the cases marked "Not run" for Android in [06](06-TEST-CASES.md) on a small and a large phone. Look hardest at:

- the keyboard covering fields or the bottom buttons
- the Back button from every sheet and from checkout while a sale is being sent
- barcode scanning with a real camera
- fingerprint unlock
- TalkBack, and the largest text size

## Release

1. In `apps/mobile/app.config.ts`, raise `version`. EAS keeps the version code and raises it for each production build. Add an entry to [14](14-CHANGELOG.md).
2. `eas submit --platform android --profile production` sends the AAB to the **internal testing** track as a draft.
3. Fill in the Data safety form from [release/12](../release/12-PRIVACY-DATA-INVENTORY.md).
4. Promote to production in stages, for example 10%, 50%, 100%.

Submitting to the store needs TeamGoDevs' approval. Nothing here does it automatically.

## Roll back

Google Play cannot return users to an older version. Halt the staged rollout, then release the previous code with a higher version code. API changes for mobile only add to the API, so older app versions keep working.
