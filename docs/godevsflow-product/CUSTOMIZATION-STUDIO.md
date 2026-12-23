# Customisation studio

## Start from what exists

The product already has a versioned configuration engine: validated data, history, rollback, archive and server-side checks. It covers custom fields (5 record types), forms, workflows, dashboards, navigation and notifications. There is also a print template designer. **The studio extends this engine; it does not replace it.**

| Capability | Today | Studio adds | Phase |
|---|---|---|---|
| Dashboards | 11 widgets, order, per role and per person | Drag and drop, sizes, saved filters, chart widget | P2 |
| Fields | 6 types on 5 record types | More records, conditional visibility, formulas from a fixed safe list | P2 |
| Forms | Builder, submissions, export | Conditions, link to records | P2 |
| Print templates | Designer for sales documents | Quotations, orders, receipts, payslips | P2 |
| Navigation | Hide and reorder | Groups, favourites, form links | P2 |
| Terminology | Missing | Rename from an approved list | P1 with industry templates |
| Roles | Custom roles | Industry starting sets | P1 |
| Notifications | Event, people, channel, text | Schedules, more events | P2 |
| Numbering | Invoices, credit notes | All documents | P2 |
| Workflows | 7 triggers, 4 actions, conditions, versions | Visual canvas, branches, steps in order, schedules, webhooks, retries, templates | P2 templates, P3 canvas |
| Reports | Fixed | Builder over approved data sets | P3 |
| Templates | Missing | Export, import, share | P3 |

## Draft, preview, publish

Saving today goes live at once. The studio adds:

1. **Draft**: private to editors.
2. **Check**: missing fields, removed options, loops, permissions.
3. **Preview**: as a chosen role, on web and phone, without saving business data.
4. **Publish**: a new version with a note.
5. **Roll back**: any earlier version becomes a new version.

## Industry updates never overwrite customers

Three layers, applied in order: **platform default**, **industry template version**, **customer changes**. Only the differences are stored for the customer. When a template improves, untouched settings update; anything the customer changed stays, and a notice offers the new option.

## What customisation can never do

- Post, edit or delete ledger, tax or stock entries, or change how they are calculated.
- Grant a permission or show data the person may not see. The menu engine already only hides and reorders.
- Reach another organisation's data.
- Hide legally required invoice content or the settings needed to undo a change.
- Run customer-written code, SQL or scripts.

Custom field names and text are treated as untrusted and displayed safely.

## Limits

Counts of fields, rules, widgets and runs come from the entitlement service, with a fixed safety ceiling for everyone.

## Report builder (P3)

Choose an approved data set, columns, filters, grouping and totals. The server builds the query from known parts, applies branch and cost permissions, limits time and rows, and runs large reports in the background. Save, share by role, schedule by email.

## Template files (P3)

Contain configuration only: no records, people, secrets or addresses. Importing shows differences, matches roles, and creates a draft.

## Mobile

Phones use every published customisation: fields, forms, menus, dashboards, words. Building on a canvas is proposed as web only, with preview, publish and rollback on the phone.
