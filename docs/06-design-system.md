# Design System — "Ledger"

Intent: software that feels like a well-made instrument for running a business. Calm, dense where work happens, precise with numbers. No decorative gradients, no glass, no emoji, no fake stats.

## Foundations
- **Type**: `Inter` variable (UI) with `font-feature-settings: "tnum", "cv11"` on numeric cells; `JetBrains Mono` only for codes/IDs. Scale (px): 12 / 13 / 14 (base) / 16 / 20 / 24. Operational screens never use headings larger than 20.
- **Colour**: neutral "paper" greys (`stone`-like, warm), one brand ink **deep teal `#0F5257`**, and semantic colours used only for state: positive `#1F7A4D`, warning `#A15C07`, danger `#B42318`, info `#2459A8`. Surfaces: canvas `#F6F5F2`, panel `#FFFFFF`, hairline `#E4E1DA`.
- **Spacing**: 4-px grid; tables use 36-px rows (comfortable) / 30-px (compact toggle).
- **Radius**: 6 px controls, 8 px panels. Never pill-shaped containers.
- **Elevation**: hairline borders, not shadows. Shadows only on overlays (menus, dialogs, drawers).
- **Icons**: Lucide, 1.75 stroke, 16/18 px.

## Layout patterns (chosen per task, not one-size)
| Pattern | Used for |
|---|---|
| Sidebar shell + top bar with org/branch switcher, search, notifications | All `/app` screens |
| Dense table + filter bar + right drawer | Users, tenants, products, audit |
| Master–detail split | Branches/warehouses |
| Matrix grid | Role permissions, plan × module |
| Document editor (header form + line grid + totals rail) | PO, invoice, journal |
| Full-bleed workstation | POS, KDS, invoice designer |
| Checklist | Onboarding/setup |

## Motion
120–180 ms, `cubic-bezier(.2,.8,.2,1)`. Drawers slide 16 px + fade; dialogs scale .98→1; dropdowns fade. Disabled entirely under `prefers-reduced-motion`.

## State requirements per screen
Loading (skeleton rows matching the final layout), empty (what this is + primary action), error (message + retry + request id), permission denied (which permission is missing), success toast, inline validation.
