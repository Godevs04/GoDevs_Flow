# Administration

These screens are for the owner and organisation administrators.

## Organisation settings

**Administration → Organisation** — legal name, GSTIN, PAN, address and state, logo, invoice terms, UPI ID for
QR codes, financial year, negative-stock policy and discount limits.

![Organisation settings](screenshots/boutique-settings.png)

## Branches and stock locations

**Administration → Branches & warehouses** — each branch you trade from, with its GSTIN and address, and the
stock locations under it (shop floor, store room, godown, kitchen). Your plan decides how many branches you may
add.

![Branches](screenshots/boutique-branches.png)

## Users

**Administration → Users** — add staff with their work email and a first password, give each a role, and limit
them to one or more branches. Disabling a user signs them out everywhere immediately.

![Users](screenshots/boutique-users.png)

## Roles and permissions

**Administration → Roles** — fifteen ready-made roles (Owner, Branch manager, Accountant, Cashier, Store
manager, Kitchen manager, HR manager and others), and any custom roles you create. Each role is a grid of
permissions by module and action: view, create, edit, delete, approve, export, print, refund, void, configure.
Permissions are checked by the server on every request; hiding a button is never the only protection.

![Roles](screenshots/boutique-roles.png)

## Modules

**Administration → Modules** lists the modules released by TeamGoDevs, whether each is in your plan, and
whether it is active. Activating checks that the modules it depends on are active; deactivating hides a module
but keeps all its records.

![Modules](screenshots/boutique-modules.png)

## Audit log

**Administration → Audit log** records sign-ins (including failed ones), role and permission changes, voids,
refunds, stock adjustments, payroll approval, module changes and settings changes: who, when, from where, and
what changed.

![Audit log](screenshots/boutique-audit.png)
