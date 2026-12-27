# Advanced wholesale

What Professional adds for a business that sells to dealers. It uses the same customers, stock, bills, credit notes and books as everything else. There is no second accounting.

## From the quotation to the last carton

```mermaid
flowchart LR
  Q[Quotation] -->|accepted| O[Sales order]
  O -->|confirm| C{Within the credit limit?}
  C -->|yes| K[Stock is kept]
  C -->|no| A[Somebody with the right approves] --> K
  K -->|not enough stock| B[Back order]
  B -->|goods arrive| K
  K -->|deliver, all or a part| I[Ordinary bill]
  I -->|goods come back| R[Ordinary credit note]
```

An order is not a sale. Nothing reaches the books, the tax summary or the stock ledger before a delivery makes a bill.

## What it does

| Part | How it works |
|---|---|
| Dealer classes | Discount, credit limit, credit days and price lists for a group. A dealer's own terms come before those of the class |
| Dealer page | Room for credit, overdue bills, open orders, how often the dealer buys, and what |
| Branches of a dealer | Only the chosen branches can take orders from the dealer |
| Price lists | For a class or for single dealers; from and until dates; smallest order; prices from a quantity; discounts by category; priority |
| Versions and approval | Every change is kept as a version. If the setting is on, a change waits until somebody approves it. The old prices count until then |
| Credit on orders | Owed plus on order may not pass the limit. Going over it needs a right, and the name of the person is kept |
| Quotation to order | At the quoted prices, to the paisa. One quotation makes one order |
| Back orders | What is missing, what is free, what suppliers still owe. New stock goes to the earliest promise |
| Goods that come back | Chosen on the order. The latest bill first, one credit note for each bill, with the state of the goods and a reason. What is owed goes down first |
| Reports | Sales by dealer, what dealers owe, sales by price list, dealer sales by item, orders fulfilled, orders to deliver, back orders. Margin and "buys every … days" are in the first one |

## Which price counts

1. A price list given to the dealer, then one given to the class. Among several: the higher priority, then the later start.
2. In a list: the item, then its style, then the closest category, then "everything".
3. If no list knows the item: the discount of the dealer, or else of the class, on the usual price.

Discounts are never added up. The counter, an order, a quotation and a report ask the same place, so they cannot differ.

## Who may do what

| Right | Owner, administrator | Branch manager | Store manager | Sales executive | Warehouse manager |
|---|---|---|---|---|---|
| See dealers and classes | Yes | Yes | Yes | Yes | No |
| Change classes and terms | Yes | No | No | No | No |
| Change the credit limit or days | Yes | No | No | No | No |
| Approve more credit | Yes | No | No | No | No |
| Approve price changes | Yes | No | No | No | No |
| See back orders | Yes | Yes | Yes | Yes | Yes |
| Give stock to back orders | Yes | Yes | No | No | Yes |
| Dealer reports | Yes | Yes | No | No | No |

Every business can give these rights to other roles. Without Professional, setting a credit limit works as it does today.

## Web and phone

Everything above works in both, with one exception: **the phone app has no quotations**, so making an order of a quotation works on the web only. That was so before this work.

## Tables

New: `dealer_classes`, `dealer_branches`, `price_list_rules`, `price_list_assignments`, `price_list_versions`, `product_images`, `expiry_subscriptions`, `expiry_notices`. All with row security. Existing tables only got new columns that are empty or have a default.

## Limits

- An item has at most 8 photos.
- A price list has up to 100 versions on screen; older ones stay stored.
- "Delivery tracking" is the delivery paper and its state in Dispatch. There is no link to a carrier.
