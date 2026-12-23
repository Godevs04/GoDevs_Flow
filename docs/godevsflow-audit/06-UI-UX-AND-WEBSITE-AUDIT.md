# 06. UI, UX and website audit

Path prefixes are defined in [report 02](02-REPOSITORY-INVENTORY.md). Findings come from code and existing screenshots.

## Website

| Item | State | Evidence or gap |
|---|---|---|
| Homepage and positioning | Good | Clear message; live modules and prices (`apps/web/src/home/LandingPage.tsx:30`, `:134`) |
| Industry pages | Partial | One on-page picker; no page per industry (`:353`) |
| Feature pages | Missing | On-page module browser only |
| Pricing | Partial | Plan cards and add-ons; no side-by-side comparison (`:446`) |
| Interactive demo | Missing | Labelled illustration only |
| Registration and sign-in | Working | `WEB/auth-pages.tsx:60`, `:160` |
| Forgot password | Missing | B1 in report 07 |
| Documentation | Not public | A user guide exists in `docs/user-guide` |
| Support | Email only | |
| Privacy, terms | Present | Not reviewed by a lawyer; registered company name, address and grievance officer missing |
| Account deletion | Good | Real self-service (`apps/web/src/home/DeleteAccountPage.tsx`) |
| Contact | Partial | One email address (`apps/web/src/home/legal.tsx:189`) |
| Search engines and sharing | Weak | Browser-rendered pages, one shared title, no sitemap or preview image |
| Analytics | None | Add a consent choice if this changes |

**Claims to correct**

- "Export lists and reports to CSV whenever you want them" (`LandingPage.tsx:541`). Most lists have no export.
- "From sign-up to your first bill in one sitting" (`:429`). Starter cannot bill, and Growth needs five separate module activations first.
- The industry section says "Any plan works" for industries without a pack (`:406`). That is not true of Starter for the same reason.

Unknown addresses such as `/pricing` show a blank page, because only `/app` has a not-found page (`WEB/routes.tsx:65`).

## Onboarding against the vision

| Step in the vision | Today |
|---|---|
| Explore industries and features | On one page |
| Select industry | At registration; only affects suggestions |
| Choose plan | At registration, as a trial |
| Select optional modules | After sign-in, one at a time |
| Register organisation | Working; branch, store, roles and trial are created automatically |
| Trial or buy immediately | Trial only |
| Automatic workspace | Created, but **every module is switched off** (`API/core/onboarding.service.ts:70`) |
| Business details | Settings page |
| Branches | One created; more by hand |
| Taxes | No setup step |
| Invite employees | Admin types a password and passes it on (`WEB/pages/UsersPage.tsx:83`) |
| Import data | Missing |
| Complete onboarding | Four-link checklist below the dashboard (`WEB/pages/HomePage.tsx:26`). It can never be completed by a business without a GSTIN (`:37`) |

**Where a TeamGoDevs person is still needed**

1. Creating the first production admin and plans (needs a developer today).
2. Confirming every subscription and add-on payment.
3. Entering TeamGoDevs' bank details before anyone can pay.
4. Any forgotten password (and there is no tool for it).
5. Restoring a suspended tenant or module.
6. Transferring ownership.
7. Erasing closed businesses.
8. Setting up a dedicated deployment.
9. All support.

## Application experience

**Strengths**

- Consistent component kit and tokens (`apps/web/src/styles.css:16`).
- Loading, empty and error states almost everywhere, with a request id for support (`apps/web/src/ui/feedback.tsx:49`).
- Navigation follows permissions; dashboard and menu can be customised.
- Labelled fields, skip link, dialog focus control, reduced motion.
- Text colours meet AA contrast: calculated between 5.1:1 and 17.9:1 for the main tokens.

**Confirmed defects**

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| U1 | High | The app's own error screen never appears. A crash or a failed download after a release shows the router's default page | `WEB/TenantApp.tsx:5`, `WEB/routes.tsx:77`; React Router 8.5.5 uses it only with data-router state |
| U2 | High | A brief network or server failure while renewing the session signs the user out and loses unsaved work | `apps/web/src/lib/api.ts:71-122` |
| U3 | High | The bill being entered is lost on reload or navigation. F5 to F8 are shown as payment keys but do nothing, and F5 reloads the page | `WEB/modules/sell/pos/PosPage.tsx:49`, `:73` |
| U4 | High | No warning before losing a half-filled form; Escape or a click outside closes it. Escape inside a picker also closes the whole form | `apps/web/src/ui/overlay.tsx:22` |
| U5 | Medium | The ended-trial message gives no link to Subscribe | `WEB/AppShell.tsx:86` |
| U6 | Medium | If gateway keys are set, "Pay online" is enabled but always fails | `WEB/pages/SubscriptionPage.tsx:313` |
| U7 | Medium | Keyboard and screen-reader gaps: menus without focus control, tabs without arrow keys, faint row focus, no focus move between pages | `WEB/AppShell.tsx:264`, `apps/web/src/ui/data.tsx:24` |
| U8 | Medium | Input borders are 1.48:1 against white; 3:1 is the target | `apps/web/src/styles.css` |

**Gaps by area**

| Area | Finding |
|---|---|
| Navigation | 99 screens in the catalogue; a full Growth tenant sees about 42. Groups do not collapse and there are no favourites |
| Dashboard | New tenants see empty widgets before their next step. No industry version |
| Search | Finds screens, not customers, bills or items |
| Tables | Search, filter and paging on most; no sorting, column choice or bulk actions; filters lost on Back |
| Forms | Many show errors only after the server replies |
| Notifications | Last 20 only; no personal preferences |
| Settings | One long page. No personal profile, password or device list |
| Help | None inside the app |
| Module discovery | Suggests modules to buy, but not ones already included and switched off |
| Language | English and Indian formats only; no Indian-language option |
| Small screens | Usable; wide tables scroll sideways |

## Recommended improvements, in order

1. Password change, reset and email invitations.
2. A setup wizard that switches on the right modules for the chosen industry and leads to the first bill.
3. Safe billing counter: saved draft, stable retry key, working shortcuts.
4. Working error screen, no sign-out on network failure, public not-found page.
5. Import for products, customers, suppliers and opening balances.
6. Card and UPI payment with automatic activation.
7. Warning before losing unsaved work.
8. Record search, sorting, export and saved filters.
9. Separate downloads for sign-in, the shop and each module group.
10. Real pages for industries, features and plan comparison, rendered for search engines.
11. In-app help built from the existing user guide.
12. Lawyer-reviewed legal pages with company details.

Keep the current visual system. These are functional problems; another redesign would not fix them.
