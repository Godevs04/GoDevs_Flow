# 09 · iOS release guide

Store requirements, checklists and blockers are in [docs/release](../release/README.md).

**Status:** the app is built and tested on iOS simulators only (see [07](07-TEST-EXECUTION-REPORT.md)). No signed build exists, and it has never run on a real iPhone.

## Before the first build

1. Join the Apple Developer Program as TeamGoDevs.
2. Register `com.godevsflow.app` and create the app in App Store Connect.
3. Create TeamGoDevs' Expo account and run `eas init` in `apps/mobile`.
4. In the Expo project, set `EXPO_PUBLIC_API_URL` for the `preview` environment. Production is already set in `eas.json`. It must start with `https://`.

## Build

```bash
cd apps/mobile
pnpm ios                                         # local development build on a simulator
eas build --platform ios --profile preview       # registered test devices
eas build --platform ios --profile production    # TestFlight and App Store
```

`apps/mobile/ios` is generated and not in git. After changing `app.config.ts` or a native package, run `npx expo prebuild --platform ios` and build again.

## Test on a real iPhone before any release

- barcode scanning, which a simulator cannot do
- Face ID on, off, refused, and changed in iOS settings
- printing to an AirPrint printer and sharing the PDF to WhatsApp
- VoiceOver through sign-in, a sale and an approval
- a slow or dropping mobile connection during a sale

## Release

1. In `apps/mobile/app.config.ts`, raise `version`. EAS keeps the build number and raises it for each production build. Add an entry to [14](14-CHANGELOG.md).
2. Send the build to TestFlight, internal testers first.
3. App Review needs a working sign-in. See [release/11](../release/11-REVIEWER-ACCOUNT-HANDOVER.md).
4. Privacy answers are in [release/12](../release/12-PRIVACY-DATA-INVENTORY.md).
5. Use phased release.

Submitting to the store needs TeamGoDevs' approval. Nothing here does it automatically.

## Roll back

Pause the phased release, then submit the previous code with a higher version. API changes for mobile only add to the API, so older app versions keep working.
