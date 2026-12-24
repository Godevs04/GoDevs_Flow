# Pricing section: UX and conversion review

Reviewed on 24 December 2026 against the built page at `http://127.0.0.1:5199/`, the code in the working tree, and `PLAN_ENTITLEMENT_AUDIT.md`. The reviewer did not build the section. Nothing was submitted and no code was changed.

File names without a path are in `apps/web/src/home/pricing/`.

## Verdict

The section is clear, calm and mostly honest. It is not ready to publish. Four things come first: every contact button leads to an address that does not exist, the unreleased phone app carries a green tick, the page says two different things about purchase orders, and the comparison hides what Growth adds.

## What works

- Starter, Growth, Professional and Enterprise look different at a glance. On a 1366 x 768 laptop all four names, price lines and buttons are on one screen.
- Professional cannot be bought anywhere. Its card is dashed, says "Coming soon", "Not on sale yet" and "No date is set yet", and its button only opens an email.
- No amount, limit, SLA, deadline or fear is shown. AI and portals are never shown as available.
- On a phone the plan tabs stay in view while the list scrolls, are 44 px high and work with the arrow keys, Home and End.
- The table has real column and row headers, and every sign is also said in words. The lowest text contrast measured was 4.85 to 1.
- If the catalogue cannot be loaded, the trial buttons change to an email question. They do not lead to a sign-up that fails.

## High

### H1. Every contact button leads to an address that does not exist

- **Where:** `parts.tsx:8`, used by `PlanAction.tsx:15, 30`, `FinalCta.tsx:14`, `PlanFAQ.tsx:20`. The address is in `packages/shared/src/site.ts:3`.
- **Evidence:** a DNS lookup of `godevsflow.com` on 24 December 2026 returned NXDOMAIN (no such domain). "Contact sales", "Ask about Professional", "Talk to our team" and "Write to hi@godevsflow.com" are all `mailto:` links to it. Enterprise has no other way in.
- **Also:** on a computer without a mail program a `mailto:` button can do nothing visible. The address is written out only in the questions, far below the cards.
- **Change:**
  1. Owner: register the domain and test the mailbox before this page goes live.
  2. Show the address under the button. The line fits in the gap those two cards already have. Replace `PlanAction.tsx:15` with:

```tsx
if (plan.sale !== 'trial') {
  return (
    <>
      <a href={mailTo(plan.subject)} className={cls}>{plan.action}</a>
      {!small && <p className={clsx('mt-2 text-[12.5px] leading-[17px]', tone === 'onDark' ? 'text-white/75' : 'text-ink-3')}>{SUPPORT_EMAIL}</p>}
    </>
  );
}
```

  It needs the imports `clsx` and `SUPPORT_EMAIL`.

### H2. The phone app has a green tick, but nobody can install it

- **Where:** `content.ts:149`, "Mobile app" row.
- **Evidence:** the table shows the solid tick and "Included" for Growth, Professional and Enterprise. "When the app is released" stands below in small grey text. The legend explains the tick as "part of the plan" and has a clock for "not available today". The Growth **card** uses the clock for the same app, so card and table disagree.
- **Why it matters:** the app is the most visible reason for a shop owner on a phone to choose Growth.
- **Change:** use the clock until the release.

```ts
const app = APP_IN_STORES ? yes() : planned('When the app is released');
// in the row, and without `detail: appNote`:
cells: feature('mobile.access', 'available', { starter: no(), growth: app, professional: app, enterprise: app })
```

  `app` must stand below the helper functions. `detail` on `Capability` and the `note` argument then have no use left.

### H3. The page contradicts itself about purchase orders

- **Where:** `../LandingPage.tsx:292-301` (Products) against `content.ts:69` and `:159`.
- **Evidence:** Products, Purchasing reads "Suppliers, **purchase orders**, goods receipts with bills, returns and payments. Included in **Starter**, Growth". The plans say purchase orders come with Growth. The audit confirms that the server refuses them on Starter.
- **Change:** the description comes from the shared module catalogue. Without touching that, add one line after `LandingPage.tsx:292`:

```tsx
{mod.moduleId === 'purchasing' && <p className="mt-2 text-[14.5px] text-ink-2">Purchase orders come with Growth. Starter records what you receive and what you owe.</p>}
```

### H4. The comparison hides what Growth adds

- **Where:** `content.ts:155-162`, "Core ERP" row.
- **Evidence:** purchase orders, accounts, staff records and documents are the real reasons to pay more. All four are squeezed into one grey 12.5 px line under "Full". In the Growth column, six of thirteen rows say "Not included" or "Not available yet". Only two solid ticks are for something that works today.
- **Also:** "Core ERP" and "Full" say little to a shop owner. "Full" is also what the audit advised against, because payroll and projects are not in it. That correction is only in the info sign.
- **Change:** keep "Core ERP" as the group title and give each part its own row. Replace the group title "Everyday business" with `Core ERP: your everyday work`, and the `erp` row with:

```ts
{ id: 'billing', name: 'Billing', summary: 'GST bills, returns and quotations', cells: { starter: yes(), growth: yes(), professional: yes(), enterprise: yes() } },
{ id: 'stock', name: 'Stock, customers and suppliers', summary: 'With purchases, expenses and dues', cells: { starter: yes(), growth: yes(), professional: yes(), enterprise: yes() } },
{ id: 'orders', name: 'Purchase orders', summary: 'Order from suppliers in writing', cells: feature('purchasing.orders', 'available', { starter: no(), growth: yes(), professional: yes(), enterprise: yes() }) },
{ id: 'accounts', name: 'Accounts', summary: 'Profit and loss, balance sheet, bank matching', cells: { starter: no(), growth: yes(), professional: yes(), enterprise: yes() } },
{ id: 'staff', name: 'Staff records', summary: 'Attendance and leave. Payroll is not part of it.', cells: { starter: no(), growth: yes(), professional: yes(), enterprise: yes() } },
{ id: 'documents', name: 'Documents', summary: 'Files kept with your records', cells: { starter: no(), growth: yes(), professional: yes(), enterprise: yes() } },
```

  This adds five rows. M2 takes some length away again on phones.

## Medium

### M1. "Pricing available soon" is not true after sign-up

- **Where:** `content.ts:233-234`; `../../app/pages/SubscriptionPage.tsx:160-162`.
- **Evidence:** by its code, the billing page in the app prints the price and the limits of each plan. The public catalogue request that this page makes also carries them. A visitor who reads "soon" and then sees an amount in the trial will wonder why it was hidden.
- **Change:** owner: approve the prices, or decide what a trial user should see until then. Meanwhile, change `pricePendingNote` to: `Nothing to pay to start. You see the price in the app before you order.`

### M2. The section is long on a phone

- **Where:** `PlanComparison.tsx:29`; `UpgradePath.tsx:26`.
- **Evidence:** at 375 x 667 the section is 5,705 px high, about eight and a half screens and 44 % of the page. The comparison is 1,900 px and "Move up" another 854 px, which mostly repeats the cards. Before the tabs there is a five-line legend, although each value already says its meaning in words.
- **Change:** show the legend only from 768 px: at `PlanComparison.tsx:29` replace the class `flex` with `hidden md:flex`. Measured: 193 px less, and the tabs follow the heading. On phones also drop the repeated list at `UpgradePath.tsx:26`: add `hidden sm:block`.

### M3. Starter does not say that it works on a phone

- **Where:** `content.ts:54`, `:61`, `:148`.
- **Evidence:** the card says "Works in your web browser" and "The phone app is part of Growth, not of Starter". A shop owner with only a phone will conclude that Starter is not for them. The questions say the opposite, 6,000 px further down. The last line also sounds as if the app exists.
- **Change:**
  - `:54`: `Works in the web browser, on a computer or phone`
  - `:61`: `The Android and iPhone app will come with Growth, not with Starter.` Restore the present text when the app is released.
  - `:148`, summary: `In the browser, on a computer or phone`

### M4. The top of the page promises accounts without naming the plan

- **Where:** `../LandingPage.tsx:126-127`, Hero.
- **Evidence:** "posts to your accounts the moment it is saved. Start with billing, and switch on stock, purchases, accounts and staff records when you need them". Stock and purchases are already in Starter. Accounts and staff records need Growth or an add-on, so "switch on" is only half the story.
- **Change:** `Every bill you ring up takes the item out of stock the moment it is saved. Start with billing, stock and purchases, and add accounts and staff records when you need them. No spreadsheets in between.`
  The illustration beside it still shows the journal. That is fine as a picture of the product.

### M5. Nothing helps a business with several branches or users to choose

- **Where:** `content.ts:274`, `:279`; the cards and the table say nothing.
- **Evidence:** the question about branches begins with a plain "Yes" and ends with "Plans differ in how many branches they include". No plan is named. It also promises that "the books come together", which is accounts, so Growth. Hiding the numbers is right; hiding that they are missing is not.
- **Change:** answer at `:279`: `Yes. Each branch has its own stock, invoice series and staff access. How many branches and users each plan covers will be published with the prices. If you have more than one branch today, write to us before you choose.`
  Drop the last two sentences again when the numbers are shown.

### M6. General trial buttons choose Growth without saying so

- **Where:** `FinalCta.tsx:13`; also `../LandingPage.tsx:104, 130, 353`.
- **Evidence:** these go to `/register` without a plan. The form then shows "Free trial of: **Recommended plan**" (`../../app/auth-pages.tsx:199`). The audit says that this means Growth. Someone who has just read "Start with the essentials" is not told.
- **Change:** link them to `/register?plan=growth`, but only while Growth is in the published catalogue. The form then shows "Growth · 14 days free", which can be changed. Naming the plan in the form's option would be the better long-term repair.

### M7. Going back with the keyboard hides the focus under the bars

- **Where:** `InfoTip.tsx:69`.
- **Evidence:** at 1366 and 1024 px, Shift+Tab upwards through the table puts "About Industry pack" behind the page header and table header (22 px and 0 px from the top). The explanation opens, but the focused button cannot be seen. This fails WCAG 2.2, 2.4.11.
- **Change:** add `scroll-mt-[136px] scroll-mb-4` to the button's classes. Tested with the same CSS on the live page: the button then stops at 136 px, in view.

### M8. Words a shop owner will not understand

- **Where:** `content.ts:59, 70, 83, 84, 154, 164, 165`.
- **Evidence:** "One trade setup" with "In preparation" is the last point on the Starter card and explains nothing. "Webhooks that report events as they happen" explains one technical word with another. "Leave" alone can be read as "to leave".
- **Change:**
  - `:59`: `Ready-made setup for your kind of shop` (note stays "In preparation")
  - `:70`: `Approvals for purchase orders and staff leave`
  - `:83`: `A connection for your website or other software (public API)`
  - `:84`: `Automatic messages to your other software (webhooks)`
  - `:166`, Starter and Growth: `planned('One kind of shop', 'In preparation')`

## Low

| # | Where | Evidence | Change |
|---|---|---|---|
| L1 | `PlanComparison.tsx:60` | "Professional" is 72 px wide in a 69 px tab at 320 px. With wider letter spacing at 375 px it runs into "Enterprise" | `text-[12px] min-[360px]:text-[13px] [overflow-wrap:anywhere]`. A 12 px size with wrapping fitted in both tests |
| L2 | `content.ts:246` | On a phone the title says "side by side", but one plan is shown at a time | `Compare the plans` |
| L3 | `../LandingPage.tsx:48, 92` | With "reduce motion" on, the menu still scrolls smoothly. "Compare all features" does it correctly. Older code | `behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'` |
| L4 | `PlanComparison.tsx:54` | At 200 % zoom on a small laptop (683 x 384) the header and tabs cover 118 px, 31 % of the height | Add `[@media(max-height:480px)]:static` |
| L5 | `PlanCard.tsx:28` | The dark Enterprise card is the heaviest thing in the row and competes with Growth, the plan meant to stand out | A matter of taste. If changed: white card with `border-night`, dark icon, outlined button |

## Tested

In Chrome through Playwright, on the built page:

- Widths 320, 375, 768, 1024, 1366 and 1440. No sideways scrolling at any of them.
- 200 % zoom, imitated by windows of 720 x 450 and 683 x 384.
- Keyboard: forwards from the pricing title into the questions, and back into the table. The focus ring was visible at each stop except M7.
- Tabs: arrow keys, Home, End, tap, and which panel is shown.
- Info signs: keyboard focus, Escape, first and second tap. Text stays inside the window.
- Table and headings as a screen reader receives them. Heading order has no gaps.
- Contrast of the text in the pricing, questions and closing sections, worked out from the computed colours.
- Reduced motion, wider letter and word spacing, and a failed catalogue request.
- Where every link leads. `/register` was opened with and without a plan; nothing was entered.

The changes in M2 (legend), M7 and L1 were tried as temporary CSS in the browser. The others are proposals and were not built.

## Not tested

- A real screen reader (VoiceOver, TalkBack, NVDA), a real phone, Safari and Firefox.
- Larger text set in the phone's own settings. Sizes on the page are fixed in px.
- Real visitors. Statements about what a shop owner will think are judgement, not research.
- The app after sign-up. M1 was read in the code.
- The catalogue on the test server is test data. The live list of plans and modules may differ.
