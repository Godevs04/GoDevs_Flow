# 05 · Test strategy

| Level | Tool | What it covers | Where |
|---|---|---|---|
| Unit | Jest | Formatting, links, permissions, token handling, cart, sale submission | `apps/mobile/test/*.test.ts` |
| Component | Jest and React Native Testing Library | Buttons, inputs, sheets, sign-in, approvals, checkout | `apps/mobile/test/ui.test.tsx` |
| API | Vitest with a real PostgreSQL database | Mobile sign-in, refresh, logout, preview, branch and business isolation, and all existing API behaviour | `apps/api/test` |
| End to end | Maestro on a simulator or phone, with a real API | Sign-in, billing, navigation | `apps/mobile/e2e` |
| Static | TypeScript, ESLint, bundle export | Types, hooks rules, unhandled promises; the iOS and Android bundles build | CI |

Jest tests replace the phone's hardware and the network. They prove how the app reacts to a reply, not what the server replies; the API tests cover that.

## Rules

- End-to-end tests run against a disposable copy of the demo database, never real customer data.
- A result is recorded only for a test that ran. Untested cases are marked as such in 06 and 07.
- A simulator result is reported as a simulator result.

## Commands

```bash
pnpm --filter @godevsflow/mobile typecheck
pnpm --filter @godevsflow/mobile test
pnpm --filter @godevsflow/mobile export:check
TEST_PG_ADMIN_URL=postgresql://<user>@localhost:<port>/postgres pnpm --filter @godevsflow/api test
maestro test -e EMAIL=<owner> -e PASSWORD=<seed password> apps/mobile/e2e/tour.yaml
```

## After each feature

Run the mobile tests, typecheck and lint. If the API changed, also run the API suite and the web browser tests.
