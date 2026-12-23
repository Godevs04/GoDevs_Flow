# 08 · Android release guide

**Status:** no Android build has been made or tested. The JavaScript bundle for Android builds; the native app has never been compiled.

## Before the first build

1. Install Android Studio, accept the SDK licences, and use Java 17.
2. Confirm that `in.teamgodevs.godevsflow` is free in Google Play. It cannot be changed after the first upload.
3. Create TeamGoDevs' Expo account and run `eas init` in `apps/mobile`. This adds the project id to the app config.
4. In the Expo project, set `EXPO_PUBLIC_API_URL` for the `preview` and `production` environments. It must start with `https://`.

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

1. In `apps/mobile/app.config.ts`, raise `version` and `android.versionCode`. EAS does not raise them for you. Add an entry to [14](14-CHANGELOG.md).
2. Upload the AAB to the **internal testing** track first.
3. Fill in the Data safety form: name, email, business records; camera used only for barcodes; data encrypted in transit.
4. Promote to production in stages, for example 10%, 50%, 100%.

Submitting to the store needs TeamGoDevs' approval. Nothing here does it automatically.

## Roll back

Google Play cannot return users to an older version. Halt the staged rollout, then release the previous code with a higher version code. API changes for mobile only add to the API, so older app versions keep working.
