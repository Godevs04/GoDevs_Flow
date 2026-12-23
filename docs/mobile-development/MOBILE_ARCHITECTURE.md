# Mobile architecture for this phase

The structure in [docs/mobile/12](../mobile/12-MOBILE-ARCHITECTURE.md) stays. This page covers what is added.

## Principles

1. The server decides. The phone never works out stock, average cost, tax to be posted or order status. It shows an estimate with the shared calculation and labels it as one.
2. Nothing is posted offline. Without a connection the draft is kept and the person is told that nothing was sent.
3. One key per receipt. The request and its key are written to the phone before sending. If no clear answer comes, the only thing offered is to send the same request again.
4. No industry names in the code of shared screens. What an item needs (batch, expiry, serial numbers) comes from the item.

## New parts

| Part | Job |
|---|---|
| `features/items` | Item form, variants, packs, photo, filters |
| `features/receiving` | Draft, lines, review, submission |
| `lib/outbox` | The sale's resend method, made reusable |
| `lib/photo` | Take or choose a photo, shrink it, remove location data |

## Receiving, step by step

```mermaid
flowchart TD
  A[Choose an order] --> C[Check quantities]
  B[Without an order: choose supplier] --> C
  C --> D[Batch, expiry, serial numbers]
  D --> E[Review: shortages, total, payment]
  E --> F[Save request and key on the phone]
  F --> G{Answer?}
  G -- Saved --> H[Receipt. Add photo of the bill]
  G -- Refused --> C
  G -- No answer --> I[Unconfirmed: send the same again]
  I --> G
```

A receipt has two states on the server, `posted` and `void`. "Draft" and "unconfirmed" exist only on the phone and are never shown as a receipt.

## Where drafts live

One file per organisation and user, in the app's private storage. A draft of one person never opens for another. It is removed when the receipt is saved or the person discards it.

## Images

Item photos are JPEG, PNG or WebP, checked by content. The phone shrinks them to 1200 pixels and removes location data before upload. Lists load small, cached images through a signed link that stops working after a while.
