# Section mapping

How the brief fits the page that exists. The page is [LandingPage.tsx](../../apps/web/src/home/LandingPage.tsx). Nothing there was changed.

| Brief | On the page today | Part of the file | Work |
|---|---|---|---|
| 1 Hero | Yes | `Hero` | Text. The second button must scroll to `products` instead of `pricing` |
| 2 Business problem | **No section** | — | Main point goes into the hero. A section needs approval |
| 3 Connected platform | Yes | `Suite`, id `products` | Heading and paragraph. Module names and descriptions come from the catalogue |
| 3 Business intelligence | **No**, nothing to show | — | Leave out |
| 4 Industries | Yes | `Industries`, id `industries` | Text only while pilots are open |
| 5 How it works | Yes, three steps | `HowBuyingWorks`, id `how` | Text |
| 6 Work from anywhere | **No section** | — | Growth description and FAQ. A section needs approval |
| 7 Customisation | **No section** | — | One fact in `Foundations`, one FAQ answer |
| 8 Integrations | **No section** | — | Leave out while Professional is hidden |
| 9 AI | **No section** | — | Leave out |
| 10 Pricing | Yes | `Pricing`, id `pricing` | Text. Cards are built from the live plans |
| 10 Plan comparison | **No table** | — | Table is written; showing it needs approval |
| 11 Why GoDevsFlow | Yes | `Foundations`, id `why` | Text, eight facts |
| 12 Security and trust | Shares `Foundations` | same | Text |
| 13 Support | **No section** | — | FAQ and `/contact` |
| FAQ | Yes, six questions | `Faq`, id `faq` | Text, fifteen questions |
| 14 Final call | Yes | `Closing` | Text |

## Texts that are not in the page file

| Text | Where to change it |
|---|---|
| Plan names, descriptions, prices, limits, trial days, included modules | Platform console → Plans |
| Module names and descriptions | [Module catalogue](../../packages/shared/src/modules/catalog.ts) |
| Launch industries, and the switch that shows industry packs | [plans.ts](../../packages/shared/src/billing/plans.ts): `LAUNCH_INDUSTRIES`, `INDUSTRY_PACKS_READY` |
| Search description, texts for shared links | [index.html](../../apps/web/index.html) |
| Page title | `document.title` in `LandingPage` |

## Pages that do not exist

The brief mentions a pricing page, feature pages and industry pages. The website has only the homepage, privacy, terms, contact and account deletion. Pricing, features and industries are sections of the homepage. Their documents here work for the sections now and for pages later.

## Tests that name today's text

[landing.spec.ts](../../tests/e2e/landing.spec.ts) looks for "kept in one place", "They are not on sale yet." and "Contact us", and for the absence of "Professional". Change the first together with the headline. Keep the others or change them in the same step.
