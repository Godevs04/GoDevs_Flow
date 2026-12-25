# 14 · Release artifacts

**No release candidate exists yet.** Test builds 0.1.0 (2) for iPhone and Android were made at Expo on 25 December 2026. The iPhone build 1.0.0 (3) followed the same day. Both iPhone builds are in TestFlight.

The finished store pictures, and how to make them again, are in [store-images](store-images/README.md). The table below lists the older files they were made from.

## Store graphics

| File in `docs/release/assets` | Size | State |
|---|---|---|
| `final/google-icon-512.png` | 512 × 512 | Old icon. Replaced by `../store-images/google-play/icon-512.png` of 25 December 2026 |
| `final/google-feature-graphic-1024x500.png` | 1024 × 500 | Awaiting approval. Made from `sources/feature-graphic.html` with the approved logo |
| `sources/screenshots-draft/iphone` (5) | 1206 × 2622 | Draft |
| `sources/screenshots-draft/ipad` (5) | 2064 × 2752 | Draft. The status bar says "GoDevsFlow Dev" |
| Android phone screenshots | | Missing: no Android build |

The screenshots are real pictures of the app with invented data. Take them again on the production build before submitting:

```bash
cd apps/mobile/e2e
maestro test -e EMAIL=<review owner> -e PASSWORD=<password> store-screens.yaml
```

The flow files use the development app's identifier; change `appId` for a production build. The App Store icon comes from the app itself.

To render the feature graphic again, open its HTML file in a browser at 1024 × 500 and take a screenshot.

## Record for each release candidate

| Version | Build number | Commit | EAS build ID | SHA-256 | Tested by | Date |
|---|---|---|---|---|---|---|
| 1.0.0 (iPhone) | 3 | `3afddad` | `7e35874c-e8d5-4497-9431-de42a74e470f` | `b4771ea6ab07889417bc7df97c3d6c652a35ea7ac043ac628c8ec54472d9eeba` | Not yet tested on a phone | 25 December 2026 |

Use `shasum -a 256 <file>`. Keep the IPA, AAB and debug symbols somewhere private, not in this public repository.
