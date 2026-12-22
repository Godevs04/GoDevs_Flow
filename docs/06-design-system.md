# Design System — "Aurora Ledger"

**Revision 2 (Dec 2026).** At the product owner's request, the original restrained "Ledger" system was replaced with a richer visual language: colour, frosted glass and motion. The discipline stays the same: colour carries meaning, density follows the task, numbers are precise, and every control works. There are still no emoji icons, no fake statistics and no decorative widgets without a job.

**Revision 3 (Dec 2026): brand kit.** Colours, logo, favicon and app icons now come from the GoDevsFlow brand kit (`docs/Utils-Images/GoDevsFlow-Brand-Kit`, tagline *Run · Manage · Grow*). Assets are served from `apps/web/public/brand/`, plus `favicon.ico` and `site.webmanifest`. `ui/brand.tsx` has two pieces. `Wordmark` is the symbol plus live text, for headers, sign-in and dark surfaces. `BrandLogo` is the full horizontal logo, for light surfaces at a readable size, such as the homepage footer and the PDF covers. The kit's emerald `#00B86B` and green `#16C784` give white text only 2.6:1 and 2.2:1, so buttons and links use a deeper emerald `#007F4C` (5.1:1). The bright greens are kept for gradients, highlights and the logo.

Implementation: `apps/web/src/styles.css` (tokens and utilities), `apps/web/src/ui/*` (primitives), and `apps/web/src/app/AppShell.tsx` (shell).

## Foundations

| Token | Value | Use |
|---|---|---|
| Type | `Inter Variable` (UI), `JetBrains Mono Variable` (codes, SKUs, invoice numbers) | Base 14 px; scale 11 / 12 / 13 / 14 / 16 / 22 / 26 / 40 (POS total). Numeric cells use `tabular-nums`. |
| Brand | Emerald `#05663F` → `#007F4C` → `#00894F` (`brand-gradient`); `brand-bright` `#00B86B`, `brand-mint` `#65E6B0` for highlights | Primary actions, active navigation, focus rings, the "Flow" of the wordmark |
| Money | Teal `#0B7D74` → blue `#2F6FDC` (`money-gradient`) | Money-in moments: take payment, completed sale, avatars |
| Night | Deep teal `#082327` (`glass-dark`: `rgb(11 44 48)` → `rgb(6 29 32)`) | Sidebar, POS totals rail, kitchen display, hero header |
| Canvas | `#F4F8F6` with a fixed **aurora** (emerald, mint and teal radial washes plus a faint dot grid); ink `#12252A` / `#3D5257` / `#62757A` | App background, behind glass |
| Panel | `rgb(255 255 255 / .78)`, 18 px backdrop blur, 160 % saturate, white hairline and inner highlight (`glass`) | Every panel, stat tile, sign-in card |
| Semantic | positive `#0F8F6B`, warning `#B26A00`, danger `#D1344F`, info `#2F6FDC`, plus soft tints | State only (stock levels, due amounts, statuses) |
| Radius | controls 9 px, panels 14 px, dialogs 18 px, badges full | |
| Elevation | `--shadow-glass` for panels, `--shadow-lift` for overlays | Overlays sit over a 3 px blurred night scrim |
| Icons | Lucide, 1.75 stroke, 16 px | Explicit icon map in `AppShell` (tree-shaken) |

## Components (`apps/web/src/ui`)

- **controls**: `Button` (primary is the gradient with a coloured glow; secondary, ghost, danger), `Input`, `Select`, `Field` (label, hint and error wired for screen readers), `Checkbox`, `Kbd`.
- **data**:
  - `Tabs`, with a sliding indicator via `layoutId`.
  - `StatTile`, a glass tile with a tinted gradient, icon chip and trend pill.
  - `CountUp`, animated numbers.
  - `BarChart`, SVG with spring-animated bars, a tooltip and a screen-reader caption.
  - `ShareBar`, a parts-of-whole bar with legend.
  - `MoneyInput`, `QtyInput` and `RateInput`: exact decimal parsing into paise, milli-units or basis points, with no float arithmetic.
  - `SearchInput` and `Pager`.
  - `EntityPicker`, `ProductPicker` and `PartyPicker`: async keyboard comboboxes.
- **feedback**: toasts (night glass), skeletons (shimmer), `EmptyState`, `ErrorState` (with request id), `Denied` (names the missing permission), `Badge` (8 tones) and `StatusDot`.
- **layout**: `PageHeader`, `Panel` (glass), and `Table`/`Th`/`Td`/`Tr` (sticky frosted header, uppercase micro-labels, hover tint).
- **overlay**: `Drawer` and `Dialog`, with a focus trap, Escape to close, and focus restored on close.

## Layout patterns (chosen per task)

| Pattern | Screens |
|---|---|
| Night-glass sidebar with grouped modules (Sell, Restaurant, Stock, Buy, Production, Money, People, Administration) and an animated active pill | All `/app` screens |
| Hero header, quick actions, KPI tiles, 14-day chart, lists | Home |
| Dense table, filter bar, right drawer | Products, customers, suppliers, users, audit |
| Document editor (header form, line grid, totals rail) | Purchase order, goods receipt, journal, adjustment |
| Full-bleed workstation | POS, kitchen display, restaurant order screen |
| Visual floor plan (status-coloured table tiles) | Restaurant floor |
| Kanban / status board | Job cards, alterations, kitchen tickets |
| Calendar grid | Attendance, appointments |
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

Invoices, payslips and statements render **black on white with no glass**. `@media print` hides the aurora and anything marked `.no-print`, and paper dimensions come from the printer profile (58/80 mm thermal, A4, A5, Letter, custom).

## State requirements per screen

Every screen has:
- a loading state (shimmer skeleton matching the final layout);
- an empty state (what the screen is for, plus the primary action);
- an error state (message, retry and request id);
- a permission-denied state (names the permission), and a separate "module not active" state;
- a success toast and inline field validation from the API's `details.fields`.
