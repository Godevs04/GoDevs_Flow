# 14 · Release artifacts

**No release candidate exists.** There is no IPA and no AAB. The only app build is an unsigned-for-release simulator build, which cannot be submitted and was not kept.

## Store graphics

| File in `docs/release/assets` | Size | State |
|---|---|---|
| `final/google-icon-512.png` | 512 × 512 | Ready. Approved icon, unchanged |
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
| | | | | | | |

Use `shasum -a 256 <file>`. Keep the IPA, AAB and debug symbols somewhere private, not in this public repository.
