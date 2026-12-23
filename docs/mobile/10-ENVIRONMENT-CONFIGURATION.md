# 10 · Environment configuration

| Setting | Meaning |
|---|---|
| `APP_ENV` | `development` (default), `staging` or `production`. Chooses the app name, identifier and link scheme |
| `EXPO_PUBLIC_API_URL` | API address without `/api/v1`. Defaults to `http://127.0.0.1:4000` in development. Staging and production builds stop unless it starts with `https://` |

Neither is a secret. Anything named `EXPO_PUBLIC_*` can be read from the installed app, so never put a key or password there.

| Environment | Name | Identifier | Link scheme |
|---|---|---|---|
| development | GoDevsFlow Dev | `in.teamgodevs.godevsflow.dev` | `godevsflow-development` |
| staging | GoDevsFlow Staging | `in.teamgodevs.godevsflow.staging` | `godevsflow-staging` |
| production | GoDevsFlow | `in.teamgodevs.godevsflow` | `godevsflow` |

All three can be installed side by side.

## Run it locally

```bash
pnpm install
pnpm dev:api                                  # terminal 1
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm --filter @godevsflow/mobile ios          # terminal 2: builds, installs and starts
```

You need Xcode and CocoaPods for iOS, or Android Studio with an SDK and Java 17 for Android. Expo Go is not enough, because Face ID and other native parts need a development build.

- **Android emulator:** the computer's API is at `http://10.0.2.2:4000`.
- **Real phone:** use the computer's network address, with both on the same network.

## Hosted builds

`apps/mobile/eas.json` has `development`, `preview` and `production` profiles. Set `EXPO_PUBLIC_API_URL` for the `preview` and `production` environments in the Expo project; it is not stored in the repository.
