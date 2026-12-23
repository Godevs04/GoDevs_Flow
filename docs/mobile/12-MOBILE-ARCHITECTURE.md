# 12 · Mobile architecture

```
apps/mobile
├── app.config.ts      identity, permissions, environments
├── src/app            screens; the file path is the route (Expo Router)
├── src/api            client, response types, query hooks, live updates
├── src/session        sign-in state, secure storage, app lock, permissions
├── src/features       billing, stock, reports and module list
├── src/ui             design tokens and components
├── src/lib            formatting, link mapping, environment
├── test               Jest
└── e2e                Maestro flows
```

The app holds no business rules. Prices, tax, stock, balances and permissions come from the API. `@godevsflow/shared` supplies money formatting and the permission check, so web and mobile agree.

## Session

1. Sign-in returns a 15-minute access token, kept in memory, and a 14-day refresh token, kept in the iOS Keychain or Android Keystore storage.
2. When a request gets a 401, one refresh runs and all waiting requests share it. The new token is saved before it is used.
3. Only a clear refusal from the server signs the person out. A lost connection or server fault keeps the session.

## Keeping businesses apart

- Every cached result is keyed by business, user and branch.
- Signing out or changing business clears the cache and the cart, cancels open requests and drops late replies.
- Old figures are never kept on screen across a branch change.
- The app never sends a business id. The server takes it from the token.

## Billing exactly once

1. The total comes from `POST /sales/preview`. The pay button is off until that total matches the cart on screen.
2. The request and a new `Idempotency-Key` are written to the phone, then sent.
3. If the reply is clear, the copy is deleted.
4. If there is no clear reply, the sale is marked unconfirmed, and new sales are blocked. The only choice is to send the same request with the same key. The server returns the saved invoice or saves it for the first time.
5. This survives closing the app. The copy belongs to one user in one business.

Returns work the same way while the screen is open.

Expenses, customer payments, stock adjustments, transfers and leave requests use `usePostOnce`. Sending unchanged details again reuses the key, so the server returns the record it already saved. Changed details count as a new entry and get a new key, so the app asks the person to check the list first. The key is not kept after the screen closes.

Other writes have no key. After a lost reply the app asks the person to check the list.

## Reading data

Lists are paged by the server and drawn with a virtualised list. Reads retry twice after a network or server fault. Writes never retry on their own. When a refresh fails, the old figures stay with a warning that they may be out of date.
