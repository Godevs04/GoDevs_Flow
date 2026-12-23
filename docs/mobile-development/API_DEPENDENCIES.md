# API dependencies

All paths start with `/api/v1`. Organisation and person come from the access token, never from the request.

## Reused as they are

| Request | For |
|---|---|
| `GET /products/lookup` | Scanning while receiving |
| `POST /products/:id/packs`, `PATCH`, `DELETE` | Packs |
| `POST /products/:id/archive` | Archive and restore |
| `GET`, `POST /categories` | Choosing or adding a category |
| `GET /custom-fields/product` | The organisation's own fields |
| `GET /purchase-orders`, `GET /purchase-orders/:id` | Orders to receive |
| `GET /suppliers`, `GET /warehouses`, `GET /branches` | Choices |

## Changed

| Request | Change | Older apps |
|---|---|---|
| `GET /products` | Filters for brand, low stock and subcategories; sorting; stock of the person's branches | Keep working |
| `GET /products/:id` | Stock of the person's branches; more details of variants | Keep working |
| `POST /products` | Repeat key respected | Keep working |
| `PATCH /products/:id` | Empty text clears brand, description, barcode or HSN | Keep working |
| `POST /products/:id/variants` | Refused on a variant | Message shown |
| `GET /stock`, `/stock/batches`, `/stock/serials`, `/serials/:no`, `/sales` | No costs without permission | Fields absent |
| `GET /suppliers/:id` | Receipts and orders of the person's branches | Keep working |
| `POST /purchases`, `POST /agriculture/procurements` | Payment permission checked, dates checked, one history entry. Refuses with `POSSIBLE_DUPLICATE` and lists the look-alike receipts; `separateFrom` (their ids and a reason) saves it as another delivery | An older app shows the message and cannot confirm. Entering it on the web works |
| `POST /purchases` | Refuses with `PURCHASE_ORDER_REQUIRED` when the business demands orders | Clear message |
| `GET`, `PATCH /settings/business` | `requirePurchaseOrder` | Keep working |
| Session | `requirePurchaseOrder`, true when it applies | Keep working |
| `GET /customers/:id`, `/statement`, `/receipts` | The person's branches only, with `branches.limited` | Keep working |
| `GET /products`, `/stock` | Search finds every word in any order; fit for large catalogues | Keep working |

## Added

| Request | For |
|---|---|
| `GET /products/brands` | Brand filter |
| `GET /products/barcode-check` | Is this code valid and free? |
| `PUT`, `DELETE /products/:id/photo` | Item photo |
| `GET /images/:token` | Showing a photo through a signed link |
| Documents of kind `purchase_receipt` | The supplier's bill, with the Documents module |
| `GET`, `POST /purchases/:id/files`; `POST …/:fileId/link`; `DELETE …/:fileId` | Photos of the supplier's bill, on every plan with receiving |

## Outside services

| Service | State |
|---|---|
| Product details from a barcode | **None chosen**, see [the comparison](BARCODE_PROVIDERS.md). The barcode check has a place for one. Until then details are typed in |
| File storage | Local folder in development, S3-compatible storage in production |
