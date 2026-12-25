# Feature catalogue

One list in `packages/shared/src/entitlements/index.ts`. The server, web app, phone app and console all read it.

| Id | Kind | State | Checked where |
|---|---|---|---|
| `mobile.access` | Switch | Available | Every request with a session of the phone app |
| `purchasing.orders` | Switch | Available | Permissions starting `purchasing.order.` |
| `automation.approvals` | Switch | Available | Saving and running a workflow with an approval step |
| `users`, `branches`, `warehouses` | Limit | Available | Adding, inviting and restoring, under a lock |
| `storage.files_mb` | Limit | Available | Every upload, under a lock |
| `automation.runs`, `messages.email`, `messages.whatsapp` | Monthly allowance | Available | Counted. Above the amount the customer is told and nothing stops |
| `api.public_access`, `api.webhooks` | Switch | Available since 25 December 2026 | Every API request, every webhook message |
| `api.calls` | Monthly allowance | Available since 25 December 2026 | Every API request; refused above the amount |
| `automation.advanced`, `analytics.advanced`, `portal.customer`, `portal.supplier`, `industry.additional_pack`, `ai.assistant`, `ai.ocr`, `messages.sms`, `infrastructure.dedicated`, `branding.white_label`, `support.priority` | | Planned | Cannot be switched on |

**States.** *Available* may be sold. *Preview* works but keeps a plan or add-on from being published. *Planned* is not built.

**What customers see:** a function that no published plan or add-on brings is not mentioned to customers who do not have it. No feature is in the state *Preview* at present.

**A new feature** needs an entry in this list and a check on the server: `requireFeature('…')` on the route, or a permission prefix in the entry. No code may compare plan names.
