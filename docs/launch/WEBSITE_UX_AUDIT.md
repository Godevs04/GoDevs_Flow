# Website check before the first launch

24 December 2026, at commit `601b3ed`. Only looked at and measured; nothing in the product was changed. The plan cards, comparison and questions had their own [review](../website/PRICING_PAGE_REVIEW.md) today and are covered here only for the two new decisions: Professional hidden, online payment only.

## What has been done since

This check describes the website before the launch work. State on 24 December 2026, on the branch `phase-6/launch`:

| Findings | State |
|---|---|
| 1, 5, 6: empty page, technical message, endless loading | Fixed. There is a "Page not found" page, a "Reload" message for every page, and the forms appear after 5 seconds at the latest |
| 2: forgotten password | Fixed. The link needs a working mail account and the public address on the server |
| 3: Professional | Removed from everything the website shows, and from its files |
| 4: bank transfer | Removed from the website and from paying for a subscription. The website says "pay online" only once `ONLINE_PAYMENTS_LIVE` in `home/pricing/content.ts` is switched on |
| 7, 8, 11 to 15: registration, sign-in, source files | Fixed |
| 9, 10, 16 to 23, 25, 26 | Fixed |
| 24: small targets on phones | Mostly fixed. Some fields and buttons in the forms are still 39 px high on phones; comfortable is 44 |
| Not tested: Safari, Firefox, real phones, real mail | Still open |

## Result

**The website is not ready for visitors yet. The design is sound and can stay.** No page scrolls sideways at any width from 320 to 1920 px, and every link inside the website opens a page. What is missing is small but visible:

1. A mistyped or old address shows an **empty white page**.
2. Someone who forgets the password finds **no help on the sign-in page**.
3. **Professional is still visible** in all parts of the plans section.
4. **Bank transfer is still promised** in three places on the homepage, and it is the only way to pay inside the app.
5. When something goes wrong while loading, visitors see **a programmer's message or wait for ever**.

Numbers 1, 3, 5 and most of the rest are small corrections. Number 2 needs a new page and a working mail account. Number 4 depends on Razorpay being connected.

## Findings, most serious first

### Before launch

| # | Place | What a visitor experiences | Smallest fix |
|---|---|---|---|
| 1 | Any unknown address, such as `/pricing` | A completely empty white page: no logo, no text, no way back | Add a "Page not found" page with the usual header, a link to the homepage and one to Contact. `apps/web/src/app/routes.tsx`, at the end of the list that starts in line 67 |
| 2 | Sign in | There is no "Forgot password". An owner who forgets it has nobody to ask, and the page does not even link to Contact | A link under the password field to a page that sends a new-password mail. Until that exists: "Cannot sign in? Get help", leading to Contact. `apps/web/src/app/auth-pages.tsx:128` |
| 3 | Plans section | Professional is shown as a card, a column, a phone tab, a step, in explanations and in an answer | See [Professional](#professional-every-place) |
| 4 | Homepage and app | "Pay by UPI or bank transfer" and "TeamGoDevs checks each payment by hand" | See [Bank transfer](#bank-transfer-every-place) |
| 5 | Any page, when a part of the site cannot be loaded. This happens with a weak connection, and to people who have the site open while a new version is published | "Unexpected Application Error!" with technical text and no button | Show the existing "Reload" message for all pages, not only inside the app. `apps/web/src/main.tsx:28-38`; the message is in `apps/web/src/app/RouteError.tsx`, whose words need to fit visitors too |
| 6 | Sign in and registration, when the server accepts the connection but does not answer | "Loading your workspace…" without end. A new visitor has no workspace and never sees the form | Show the form after about 5 seconds. `apps/web/src/app/routes.tsx:41-65` and `apps/web/src/lib/api.ts:82` (no time limit) |
| 7 | Registration, business name left empty | "Too small: expected string to have >=2 characters" | "Enter your business name". `packages/shared/src/schemas/index.ts:50` |

### Soon, best before launch

| # | Place | What a visitor experiences | Smallest fix |
|---|---|---|---|
| 8 | Registration from the buttons at the top, in Industries and at the end of the homepage | The plan reads "Recommended plan" and is not named. The server then starts Growth | Choose the plan that the server names as its default, so that "Growth · 14 days free" is shown. `auth-pages.tsx:168` and `202` |
| 9 | Products, Payroll and Projects | "Included in: Any plan, as an add-on". The plans section says that neither plan has them, and they can only be ordered after subscribing | Leave out modules that no plan on sale includes, or say "Not in a plan". `LandingPage.tsx:239` or `304` |
| 10 | Phones, and any window under 768 px | The links Products, Industries, Pricing and Why are missing, without a menu in their place. The page is about 13,300 px long on a phone. Only "Compare the plans" jumps ahead | A small menu button, or a line of links under the header. `LandingPage.tsx:98` |
| 11 | Sign in and registration, speed | On a slow phone the form appears after **5.0 seconds**. The homepage needs 2.4. The two forms load the whole business app first (463 of 1,004 KB) | Load the two forms separately from the app. `main.tsx:37` and `routes.tsx:67-74` |
| 12 | Registration, second step | The browser's Back button leaves the page, and everything typed is lost. The page's own Back button works | Give the second step its own entry in the browser history. `auth-pages.tsx:163` and `217-220` |
| 13 | Sign in and registration without internet | The message appears in the corner and disappears after 7 seconds | Show it above the button, as for a wrong password. `auth-pages.tsx:80` and `183` |
| 14 | The panel beside sign-in and registration | Promises "payroll with PF, ESI and PT", which is in neither plan on sale | "Attendance and leave". `auth-pages.tsx:37` |
| 15 | Published files | The build also publishes the readable source code with internal comments (13 files) | Do not produce them for the public build. `apps/web/vite.config.ts`, last setting |

### Small

| # | Place | What happens | Smallest fix |
|---|---|---|---|
| 16 | Homepage while loading | Google's measure for a jumping page is 0.24 on a computer and 0.45 on a phone; good is below 0.1. Hardly visible, because it comes from the pulsing grey box under Products. Without the pulse it is 0.001 on a computer | Remove `animate-pulse`. `LandingPage.tsx:273` |
| 17 | Top of the page while loading | "Free trial" becomes "14-day free trial" and pushes the words beside it 42 px aside | Say 14 days from the start, since that is decided. `LandingPage.tsx:141` |
| 18 | Products, when the server does not answer | A heading with nothing under it | Hide the section or add one sentence. `LandingPage.tsx:274` |
| 19 | Industries | "GST billing at the counter, with returns and quotations" can be read as filing GST returns. Already known, still open | "with quotations and sales returns". `LandingPage.tsx:342` |
| 20 | Browser tab | Sign in, registration and unknown pages are all called only "GoDevsFlow" | "Sign in · GoDevsFlow" and "Start your free trial · GoDevsFlow". `auth-pages.tsx:59` and `159` |
| 21 | Header at exactly tablet width, 768 px | "Why GoDevsFlow" breaks into two lines. Right from 800 px | Forbid the line break and make the gaps slightly smaller. `LandingPage.tsx:94-100` |
| 22 | Products, keyboard | The groups are announced as tabs, but the arrow keys do nothing. The Tab key works | Ordinary buttons with a "selected" state, or arrow keys as in the plan tabs. `LandingPage.tsx:257-280` |
| 23 | Homepage address | A link to `godevsflow.com/#pricing` opens the top of the page. Such links are useful in messages and advertising | Scroll there once after loading. `LandingPage.tsx:58` |
| 24 | Small targets on phones | Links under the forms are 15 px high, footer links 30 px and the header buttons 34 px. Comfortable is 44 | More space around them. `auth-pages.tsx:24`, `130`, `275`; `legal.tsx:16`; `LandingPage.tsx:106-107` |
| 25 | File sizes | The tab icon is 87 KB and the logo 64 KB | Save both smaller. `apps/web/public/favicon.ico`, `apps/web/public/brand/logo-horizontal-480.png` |
| 26 | Sign in | "Use the email your organisation admin registered for you" does not fit an owner who registered alone | "Use the email of your GoDevsFlow account." `auth-pages.tsx:87` |

## Professional: every place

All of it is on the homepage. Files are in `apps/web/src/home/pricing/`.

| Where a visitor sees it | File and line |
|---|---|
| Card with "Ask about Professional" and the mail subject "Question about Professional" | `content.ts:78-90` |
| Column, phone tab and step | `content.ts:25` (the list that creates all of them) |
| Its value in every row | `content.ts:130, 151, 152, 163, 177, 182, 188, 199, 204, 206, 207, 213, 217, 219` |
| Explanations behind the "i": Public API and Webhooks | `content.ts:198, 203` |
| Step "Connect your tools" | `content.ts:230` |
| Sentence above the comparison | `content.ts:259` |
| Hidden caption, read aloud by screen readers | `content.ts:260` |
| Question "Can I connect other applications?" | `content.ts:292` |
| Icon | `parts.tsx:10` |

**Only hiding the column is not enough.** The words would stay in the files that every browser downloads. Remove them from `content.ts`; the earlier version stays in the project's history. The internal plan settings in `packages/shared/src/entitlements/index.ts` stay as they are.

**Not visible today, but it depends on a setting:** the plan choice at registration (`auth-pages.tsx:203`), the plans under Subscription & billing and the upgrade suggestions in the app show every plan that is published in your console. They do not name Professional while it is unpublished. At present the server also refuses to publish it, because its API is not approved. Do not publish it before you decide to launch it.

**Implied:** the comparison still shows public API, webhooks, portals and AI as "Not included" for Starter and Growth. With Enterprise beside them this is correct and does not point to a hidden plan.

**Tests that expect Professional** and must change with it: `tests/e2e/landing.spec.ts:12, 25-31, 74` and `apps/web/test/pricing.test.tsx:19-20`.

### How the three plans should stand

Tried on the finished page at eight widths. Nothing was cut off and nothing scrolled sideways.

| Part | Phone | Tablet, 768 to 1023 px | Computer, from 1024 px | Where |
|---|---|---|---|---|
| Cards | One below the other | Starter and Growth side by side, Enterprise across the full width below | Three in a row, 315 to 374 px wide, buttons level | `PricingSection.tsx:44`: `md:grid-cols-2 lg:grid-cols-3`. `PlanCard.tsx:26`: Enterprise also `md:max-lg:col-span-2` |
| Comparison | Three tabs instead of four, at least 92 px each | Table with three plan columns | The same, 228 to 269 px each | `PlanComparison.tsx:56`: `grid-cols-3`. `EntitlementTable.tsx:20` span 3, `:25` last column is 2, `:34` colSpan 4 |
| Steps | One below the other with the line | Three side by side | Three rising steps | `UpgradePath.tsx:6` three heights (56, 28, 0), `:13` `md:grid-cols-3`, `:20` `i < 2` |

In `UpgradePath.tsx`, everything that now begins at `sm:` must begin at `md:`, so that three steps are never two and one. Growth stays in the middle with its green frame, and Enterprise stays the dark card at the end.

## Bank transfer: every place

**On the website**

| Text | File and line | Proposed |
|---|---|---|
| "Pay by UPI or bank transfer" | `LandingPage.tsx:141` | "Pay online when you subscribe" |
| "pay the invoice by UPI or bank transfer" | `LandingPage.tsx:389` | "You see the exact amount before you order, and pay online." |
| "How do I pay?": UPI or bank transfer, checked by hand, pay a few days early | `pricing/content.ts:289` | A new answer, once the payment works |
| "Growth then starts once we have confirmed the payment", and the same for modules | `pricing/content.ts:282, 287` | "once your payment is confirmed" |
| Privacy: "payment references", and Razorpay only for payments by the customers of a business | `legal.tsx:82, 105` | Name the payment provider for the subscription too. For the lawyer's review |

"Paid · UPI" in the picture at the top (`LandingPage.tsx:187, 217`) is a shop customer paying the shop. It can stay.

**In the app, for the owner who subscribes**

- `SubscriptionPage.tsx:105, 117-120, 292, 310, 325, 331, 336-346`: the whole window for paying, with bank details and the UTR number
- `ModulesPage.tsx:149`
- `platform/saas-invoice.tsx:190-194`: bank details on the invoice
- Server messages: `apps/api/src/modules/platform/payment-adapters.ts:28, 36, 47, 50` and `tenant-billing.routes.ts:106`
- User guide: `docs/user-guide/12-administration.md:103-104` and `14-limitations.md:22`

**Order matters.** Razorpay cannot take a payment yet: the server refuses it even with keys (`payment-adapters.ts:50`). If the bank details go first, nobody can pay at all. The website may say "pay online" only from the day it works. For a launch with trials only, leave out the sentence about paying.

## Tested and found right

A production build was tested in Chrome, with the real list of plans from the development server.

| Check | Result |
|---|---|
| 11 addresses at 10 widths, 320 to 1920 px | No sideways scrolling and no cut-off text. This includes zooming to 400 % on a normal screen |
| Links on the 7 public pages | All 9 links inside the website open the right page. 4 links open a mail |
| Readable colours | No text is below the required contrast. Only the green part of the logo is, which is allowed |
| Keyboard, homepage on a computer | 52 stops from top to bottom, each with a visible frame and none behind the header |
| Moving between pages | New pages open at the top. Back returns to the same place |
| Forms | The cursor goes to the first wrong field, and its message is linked to it for screen readers. The page's own Back button keeps what was typed. The chosen plan is carried over |
| Titles | Homepage, privacy, terms, contact and delete account each have their own |
| Legal, contact and delete account pages | Readable at every width. Deleting explains itself, and nothing is deleted at the first step |
| Shop address that does not exist | A clear message |

| Speed | Good line, 1440 px | Slow phone line, slow phone | Size |
|---|---|---|---|
| Homepage | 0.6 s | 2.4 s | 599 KB |
| Registration | 1.0 s | 5.0 s | 1,004 KB |
| Privacy | 0.4 s | 1.8 s | 411 KB |

The time is until the first text appears. "Good line" is 9 Mbit/s. "Slow" means 1.6 Mbit/s and a processor slowed down four times.

## Not tested

- Safari, Firefox, real phones and real screen readers.
- The real server and its speed. The times above come from this computer with a simulated line.
- A finished registration, a real sign-in and a real deletion, because they write data. For the messages, sending was blocked.
- The steps of Delete account after signing in. They were only read.
- Whether mail to `hi@godevsflow.com` arrives. This was already open in the pricing report.
- Everything inside the app after signing in, apart from reading the texts on payment and plans.
