# Store images

Made on 25 December 2026 from real screens of the app with invented demo data. Awaiting the owner's approval.

| Folder | Upload to | Size |
|---|---|---|
| `app-store/iphone-1206x2622` (7) | App Store Connect, iPhone with Dynamic Island, medium display | 1206 × 2622 |
| `app-store/ipad-2064x2752` (5) | App Store Connect, iPad 13-inch | 2064 × 2752 |
| `app-store/header` | Header asset | 3840 × 1646 |
| `app-store/search-result` | Search result asset. Use the large one | 3840 × 2560, 1920 × 1280 |
| `app-store/header-and-search` | One picture for both places, instead of the two above | 5244 × 2950 |
| `google-play` | App icon `icon-512.png` and feature graphic | 512 × 512, 1024 × 500 |
| `app-store/icon-1024.png` | Nowhere: App Store Connect takes the icon from the build. For press and the website | 1024 × 1024 |
| `icon-choices` | The icon in green (in use), dark and white, to choose from | 1024 × 1024 |
| `opening-preview.mp4` | Nowhere: shows how the app opens | |

Upload screenshots in the order of their numbers; the green curve continues from one to the next.

- **iMessage App:** leave that section empty. It is for apps that work inside Messages.
- **iPhone Duo:** none on purpose. [Apple asks for them from April 2027](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), and on that phone the system clock still covers part of our screens.
- **Android phone screenshots:** missing. Take them on a real Android phone; Google needs at least two.

## What was changed in the screens

The status bar shows 9:41 with full battery. On iPad, the date and the name of the test build were removed from it. The Google banner leaves the status bar out. Nothing else was changed.

## Make them again

Put new screens in `sources/screens`, edit the texts at the top of `sources/make.mjs`, then run:

```bash
node docs/release/store-images/sources/make.mjs
```

The icons of the app and of both stores come from one drawing, `apps/mobile/assets/brand/mark.json`. After a change to it, run this first:

```bash
node docs/release/store-images/sources/make-icons.mjs
```
