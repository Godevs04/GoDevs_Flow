# 04 · Mobile design system

The app shares its colours, fonts and flat style with the web app (`docs/06-design-system.md`) and uses phone patterns for navigation and input. The rules come from the ui-ux-pro-max skill: flat surfaces, dense but readable data, 44 px or larger touch targets, visible labels.

Code: `apps/mobile/src/ui`. Tokens: `theme.ts`.

## Colour

| Token | Value | Use |
|---|---|---|
| `brand` | `#007f4c` | Main buttons, links, selection. Emerald darkened so white text reaches 5.1:1 |
| `rail` | `#082327` | Selected chips, scanner, messages |
| `mint` | `#65e6b0` | Scanner frame only |
| `canvas`, `surface`, `line` | `#f8fafc`, `#ffffff`, `#e2e8f0` | Page, panels, borders |
| `ink`, `ink2`, `ink3` | `#0f172a`, `#334155`, `#56647a` | Text, secondary, tertiary |
| `positive`, `warning`, `danger`, `info` | `#067647`, `#b54708`, `#c4320a`, `#175cd3` | Status text, each on its own pale background |

Status is always written in words; colour only supports it.

## Type, spacing and shape

Fira Sans, 13 to 28 px. Body and inputs are 16 px. Amounts use tabular figures. Text follows the phone's size setting up to 200%. Spacing steps are 4, 8, 12, 16, 24 and 32. Corners are 6 to 10 px, 16 px on sheets. There are no shadows or gradients; borders separate surfaces.

Icons are Lucide, 16 to 22 px in the interface. The logo and symbol are the approved files, unchanged. The Android icon layer is the approved icon with padding.

## Components

| Asked for | In code |
|---|---|
| Primary, secondary and icon buttons | `Button` (`primary`, `secondary`, `danger`, `quiet`), `IconButton` |
| Text, password, search inputs | `TextInput`, `PasswordInput`, `SearchInput`, `FormInput` |
| Dropdown, select | `SelectField` (opens a sheet; searchable above 8 options) |
| Date, time | `DatePicker`, `TimePicker` (native) |
| Filter panel | `FilterChips`, `RangeChips` |
| Bottom sheet, confirmation, toast | `BottomSheet`, `ConfirmationDialog`, `toast()` |
| Badge, avatar, card, metric | `StatusBadge`, `Avatar`, `Panel`, `MetricSummary`, `Field` |
| List, transaction, invoice, product, notification items | `ListItem`, `ProductItem` |
| Loading, empty, error, no access, no network | `Skeleton`, `EmptyState`, `ErrorState`, `PermissionDeniedState` |
| Pagination | `PagedList` loads the next page while scrolling |

## Behaviour

- One main action per screen, fixed at the bottom within thumb reach.
- Money actions name the amount: "Take ₹1,450.00".
- Actions that cannot be undone ask first and say what will happen.
- Working buttons show a spinner and cannot be pressed twice.
- The loading pulse stops when the phone asks for reduced motion.
- Every control has a role and a label for screen readers, and errors are read with their field.

The app is light only, like the web product.
