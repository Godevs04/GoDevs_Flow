# Website: texts, pages and search engines

24 December 2026, branch `launch/website`. Nothing is published.

## Result

**The website texts are ready for a launch with free trials, once five things outside this work are done:**

1. The domain `godevsflow.com` is bought and the website is online.
2. The server can receive enquiries. The form is finished, but the part that stores them is built on another branch.
3. You supply the company facts [below](#company-facts-you-must-supply).
4. A lawyer reads the sentences [below](#for-a-lawyer).
5. Someone decides what happens to trials that end before online payment works. See [Decisions](#decisions-for-you).

![Plans on a computer](previews/plans-desktop.jpg)

## Pages

| Page | Address | State |
|---|---|---|
| Homepage | `/` | Changed: three plans, no trades named, no bank transfer |
| About | `/about` | New. Only facts about the product; nothing about the company beyond its name |
| Questions | `/faq` | New. 20 questions; the 10 about plans are the same as on the homepage |
| Support | `/support` | New. Shows only the ways you switch on in the console. Today: the form |
| Contact | `/contact` | Changed: a form with a reference number. Email is the second way |
| Refunds and cancellation | `/refunds` | New. Describes what the product does; promises nothing new |
| Privacy | `/privacy` | Changed |
| Terms | `/terms` | Changed |
| Delete account | `/delete-account` | Checked. Only the way to ask for help changed |

Pictures: [plans on a phone](previews/plans-phone.jpg) · [contact](previews/contact-desktop.jpg) · [about and refunds](previews/about-and-refunds-desktop.jpg) · [new pages on a phone](previews/new-pages-phone.jpg)

## What changed

- **Professional is gone** from every public text, address and file of the website. The internal plan settings are untouched. The comparison has 13 rows instead of 17. Rows that nobody could have (AI, portals, public API, webhooks) are removed, and "Links to other software" says what is possible today: CSV files.
- **Bank transfer and checking by hand are gone.** One switch, `ONLINE_PAYMENTS_LIVE` in `apps/web/src/home/pricing/content.ts`, changes all payment texts. It is off: the pages say that the trial is open and paid plans are not. **Turn it on only after a real payment has worked.** No text says that money is taken automatically.
- **Enterprise starts with the form**, because the mailbox does not exist yet. If sending fails, the typed text stays.
- **No trade is named.** The page says that setups for particular trades are in preparation.
- Payroll and Projects are no longer offered under Products, because no plan on sale includes them.
- Phones have links to the parts of the page. The logo and tab icon are smaller. The build no longer publishes the source code.

## Company facts you must supply

I found none of these in the project, so no page mentions them.

| Fact | Where it is needed |
|---|---|
| Legal name and form of the business behind TeamGoDevs | Terms, privacy, refunds, invoices |
| Registered address, and GSTIN if there is one | Terms, contact. Razorpay usually asks for them on the website |
| Name and contact of the person for complaints | Privacy |
| A phone number, if you want to show one | Contact |
| Is "made in India" correct? It is on the homepage today | Homepage |
| Is `teamgodevs.in` yours? It is shown on the sign-in page | Sign-in, search data |
| Who reads the enquiries, and how often | Contact |

## For a lawyer

| Page | Sentence | Question |
|---|---|---|
| Terms, refunds | "Amounts already paid are refunded only where the law requires it or we agree in writing." | Is this enough? What applies to a double or wrong payment? |
| Refunds | "This page explains the terms; it does not replace them." | Is one binding text better? |
| Terms | "Until you cancel, a subscription renews by itself… We do not take money by ourselves: you pay each invoice." | Is notice before renewal needed? |
| Terms | "If an invoice is not paid, paid modules may pause after a grace period." | Must the number of days be stated? The product uses 7 |
| Terms | "our total liability in any 12 months is limited to what you paid us…" | Is it valid? |
| Terms | "The laws of India apply to these terms, and Indian courts have jurisdiction." | Name a city? |
| Privacy | "Razorpay, our payment provider, when you pay online for your GoDevsFlow subscription…" | Is it complete? |
| Privacy | "Enquiries and support conversations: until we delete them." | A fixed period would be better. You decide how long |
| Privacy | "You can ask to see, correct or delete your personal data, or withdraw consent." | Is it enough under India's data protection law? A named contact is missing |
| Privacy | "if a breach affects you, we will tell you and the authorities as the law requires." | Are the deadlines clear inside the company? |

## Search engines and shared links

**Done**

- Each of the 9 pages has its own title, description, address and sharing text, and one sharing picture made from your logo. They stand in the page file itself, because most link previews run no program code. The build writes them; no new package was needed.
- Data for search engines names TeamGoDevs, GoDevsFlow and the questions. It has no price and no rating, so Google will not show stars or prices.
- The sitemap lists the 9 pages. The app, console, sign-in and unknown addresses tell search engines to leave them out.
- On Vercel an unknown address will answer "404 not found". The website lists every address of the app in `apps/web/vercel.json`. An app address missing there still opens, but with that answer. A test finds such gaps.

**What the hosting cannot do:** it cannot know whether a page inside the app or the online store of a customer exists. Those addresses always answer "found", and the page itself says if there is nothing.

**After the domain is bought**

1. Open an unknown address and check for the answer 404. Vercel and the Nginx settings could not be tried here.
2. Share a link on WhatsApp and LinkedIn and look at the preview.
3. Register the site in Google Search Console and Bing Webmaster Tools, and send the sitemap.
4. Only then judge positions in search. No search volumes were measured.

## Counting visitors

There is no counting today, and the privacy policy says so. **Recommendation: start without it.** Sign-ups per plan and enquiries are already in your own records, and Search Console shows for free which searches bring people. If you later want visits per page, use a service without cookies, and change the privacy policy first.

## Checks

| Check | Result |
|---|---|
| Types, style, production build | Clean |
| Web, parts of screens | 63 passed, 32 of them new |
| Browser tests with a stand-in for the server | 11 passed. Three that write data were not run in full; they need the real server |
| 9 pages at 320, 375, 768, 1024 and 1440 px | No sideways scrolling |
| Readable colours | Lowest text above 4.5 to 1; only the green part of the logo is below, which is allowed |
| Keyboard | Every stop has a visible frame |
| Jumping while loading, at 375 and 1440 px | 0.03 or less on every page; good is below 0.1 |

Not tested: Safari, Firefox, real phones, real screen readers, Vercel, Nginx, and the form with the real server.

## Decisions for you

1. **Trials that end before payment opens.** Fourteen days after the first sign-up, a customer cannot open the records and cannot pay. Open payment first, or extend trials by hand until then.
2. **Refunds** beyond the present sentence, for example for a double payment.
3. **How long** enquiries and support conversations are kept.
4. **Email address on the website.** It is shown on Contact, Privacy, Terms and Delete account. If the mailbox is not ready on launch day, take it off.
5. **Logo files.** In the brand kit the last letter of "GoDevsFlow" is slightly cut off at the right edge. Ask your designer for a clean file.

### Decided here

| Decision | Reason |
|---|---|
| Questions have their own page, and the homepage keeps its ten | A page can be linked from Support and the footer; the homepage does not get longer |
| No trial button at the top of Contact, Privacy and Terms | The phone app opens these pages, and the stores do not allow an app to lead to buying elsewhere |
| "Standard support" for Starter and Growth | Email support is not switched on, so it is not promised |
| The app addresses are no longer closed in `robots.txt` | A search engine must be able to open a page to see that it wants to be left out |
