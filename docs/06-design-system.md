# Design System — "Workspace"

**Revision 2 (Dec 2026).** At the product owner's request, the original restrained "Ledger" system was replaced with a richer visual language: colour, frosted glass and motion. The discipline stays the same: colour carries meaning, density follows the task, numbers are precise, and every control works. There are still no emoji icons, no fake statistics and no decorative widgets without a job.

**Revision 3 (Dec 2026): brand kit.** Colours, logo, favicon and app icons now come from the GoDevsFlow brand kit (`docs/Utils-Images/GoDevsFlow-Brand-Kit`, tagline *Run · Manage · Grow*). Assets are served from `apps/web/public/brand/`, plus `favicon.ico` and `site.webmanifest`. `ui/brand.tsx` has two pieces. `Wordmark` is the symbol plus live text, for headers, sign-in and dark surfaces. `BrandLogo` is the full horizontal logo, for light surfaces at a readable size, such as the homepage footer and the PDF covers. The kit's emerald `#00B86B` and green `#16C784` give white text only 2.6:1 and 2.2:1, so buttons and links use a deeper emerald `#007F4C` (5.1:1). The bright greens are kept for gradients, highlights and the logo.

**Revision 4 (Dec 2026): "Workspace".** The product owner supplied a reference dashboard (`docs/Utils-Images/sample/image.png`) and asked for the whole app to follow it. The frosted-glass Aurora look was replaced by a light, bordered workspace:
- a floating light-grey sidebar with a business card, Quick search (⌘K) and a solid active item;
- breadcrumbs above a bold page title;
- grey KPI tiles with a trend pill;
- white bordered panels and tables with a grey rounded header row;
- soft tinted status pills and timeline bars with a coloured leading edge.

The brand's emerald replaces the reference's blue. Changing `--color-brand` and `--color-brand-strong` in `styles.css` re-colours the whole app. Revisions 2–3 below are kept as history. Where they conflict with the tables in this document, the tables win.

Implementation: `apps/web/src/styles.css` (tokens and utilities), `apps/web/src/ui/*` (primitives), and `apps/web/src/app/AppShell.tsx` (shell).

## Foundations

| Token | Value | Use |
|---|---|---|
| Type | `Inter Variable` (UI), `JetBrains Mono Variable` (codes, SKUs, invoice numbers) | Base 13.5–14 px; page title 22 px; KPI value 26 px; POS total 40 px. Numeric cells use `tabular-nums`. |
| Brand | `brand` `#007F4C` (hover `#05663F`), `brand-soft` `#E7F6EE`, `brand-bright` `#00B86B`, `brand-mint` `#65E6B0` | Primary button, active navigation item, focus rings, links. One primary action per screen. |
| Accent | teal `#0B7D74` / `#E3F5F3` | Money-in moments (take payment, collected) |
| Surfaces | canvas and panel `#FFFFFF`, `sunken` `#F5F6F7` (KPI tiles, table header, hover), `rail` `#F3F4F6` (sidebar) | Flat. No blur, gradients or background washes. |
| Lines | `line` `#EAECEF`, `line-strong` `#DCDFE4` | 1 px borders on panels, inputs and pills |
| Ink | `#15171B` / `#4A5059` / `#6B727C` (4.6:1 on white) | Text levels |
| Semantic | positive `#067647`, warning `#B54708`, danger `#C4320A`, info `#175CD3`, each with a soft tint | Status pills, timeline bars, amounts due |
| Radius | controls 10 px, panels 16 px, pills 6 px | |
| Elevation | `--shadow-glass` (1 px hairline shadow) for panels, `--shadow-lift` for menus and overlays | Overlays sit over a 25–30 % slate scrim |
| Icons | Lucide, 1.75 stroke, 16–18 px | Explicit icon map in `AppShell` (tree-shaken) |
| Night | deep teal `#082327` | Kept only for wall screens (kitchen display) and the sign-in brand panel |

## Components (`apps/web/src/ui`)

- **controls**: `Button` (primary is solid brand; secondary is white with a border; ghost; danger). Every `select` gets a custom chevron., `Input`, `Select`, `Field` (label, hint and error wired for screen readers), `Checkbox`, `Kbd`.
- **data**:
  - `Tabs`, with a sliding indicator via `layoutId`.
  - `StatTile`, a grey bordered tile: icon and label, ↗ link arrow when it opens a report, 26 px value and a trend pill.
  - `CountUp`, animated numbers.
  - `BarChart`, SVG bars on a grey track (the latest or hovered bar at full colour), spring-animated, with a tooltip and a screen-reader caption.
  - `ShareBar`, a parts-of-whole bar with legend.
  - `MoneyInput`, `QtyInput` and `RateInput`: exact decimal parsing into paise, milli-units or basis points, with no float arithmetic.
  - `SearchInput` and `Pager`.
  - `EntityPicker`, `ProductPicker` and `PartyPicker`: async keyboard comboboxes.
- **feedback**: toasts (solid ink), skeletons (shimmer), `EmptyState`, `ErrorState` (with request id), `Denied` (names the missing permission), `Badge` (8 tones) and `StatusDot`.
- **layout**: `PageHeader`, `Panel` (white, bordered, title without a divider), and `Table`/`Th`/`Td`/`Tr` (grey rounded header row in sentence case, 44 px rows, hover tint).
- **overlay**: `Drawer` and `Dialog`, with a focus trap, Escape to close, and focus restored on close.

## Layout patterns (chosen per task)

| Pattern | Screens |
|---|---|
| Floating light sidebar: business card with branch switcher, Quick search, grouped modules with a solid animated active item, a shortcuts or trial card, and Support and Settings. Header with breadcrumbs, notifications and the user menu. | All `/app` screens |
| Greeting row with quick actions, KPI tiles, 14-day chart, lists | Home |
| Dense table, filter bar, right drawer | Products, customers, suppliers, users, audit |
| Document editor (header form, line grid, totals rail) | Purchase order, goods receipt, journal, adjustment |
| Full-bleed workstation | POS, kitchen display, restaurant order screen |
| Visual floor plan (status-coloured table tiles) | Restaurant floor |
| Kanban / status board | Job cards, alterations, kitchen tickets |
| Calendar or timeline grid with soft tinted bars | Attendance, appointments, stylist calendar, room chart, clinic reception, crop plots |
| Paper-true preview (mm-accurate canvas) | Invoice designer, print view |

## Motion (`motion/react`)

- Page transitions: 160 ms fade and 6 px rise, keyed by route.
- Navigation: a spring-animated active pill (`layoutId`).
- Lists: staggered row entry, capped at 15 rows × 15 ms.
- POS: new cart lines flash emerald, removed lines slide out, the total re-animates on change, and a spring check confirms a completed sale.
- Charts: bars grow with a spring; share bars sweep in.
- Overlays: drawers slide 24 px, dialogs pop from 0.98.

All motion runs inside `MotionConfig reducedMotion="user"`, and the CSS animations are disabled under `prefers-reduced-motion`.

## Print surfaces

Invoices, payslips and statements render **black on white**. `@media print` hides the app chrome and anything marked `.no-print`, and paper dimensions come from the printer profile (58/80 mm thermal, A4, A5, Letter, custom).

## State requirements per screen

Every screen has:
- a loading state (shimmer skeleton matching the final layout);
- an empty state (what the screen is for, plus the primary action);
- an error state (message, retry and request id);
- a permission-denied state (names the permission), and a separate "module not active" state;
- a success toast and inline field validation from the API's `details.fields`.
