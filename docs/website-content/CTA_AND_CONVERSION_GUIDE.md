# Buttons and the way to a trial

## The journey

| Step | Visitor asks | Page answers | Button |
|---|---|---|---|
| Arrive | What is it, and is it for me? | Hero | Start free trial · Explore GoDevsFlow |
| Explore | Does it do what I need? | Products | Try {module} free |
| Fit | Does it suit my trade? | Industries | Start free trial |
| Effort | How hard is it to start? | How it works | None |
| Choose | What does it cost? | Pricing | Start trial on this plan |
| Trust | Can I rely on it? | Why, questions | None |
| Decide | | Closing | Start free trial |
| Begin | | Two short forms, then **Get started** on the home screen | |

## Buttons

| Text | Goes to | Use |
|---|---|---|
| Start your {trialDays}-day free trial | `/register` | Hero |
| Start free trial | `/register` | Header, industries, closing |
| Start {trialDays}-day free trial | `/register?plan=starter` or `growth` | Plan cards |
| Explore GoDevsFlow | Products section | Second button in the hero |
| Explore Growth | Pricing section | Mobile text, when allowed |
| Contact us | Email | Enterprise |
| Sign in | `/login` | Header, closing |

Without a chosen plan, sign-up starts a Growth trial. The form lets people change it, so say "Starter or Growth" near the button.

## Rules

- One main action everywhere: the trial. At most one quieter button beside it.
- State near the main button: how long, no card, how to pay later.
- No countdowns, "only today", invented discounts or invented numbers of customers.
- Say what happens at the end of the trial before sign-up. Question 11 does.
- A plan or feature that is not on sale gets no button.

## Inside the product

Use the same tone when someone reaches the edge of a plan: what they tried, which plan includes it, what happens to their data, one button.

| Moment | Text |
|---|---|
| Starter customer opens the app | Growth brings GoDevsFlow to your phone: billing, stock, scanning and receiving goods. Your business is ready in the web browser, with all your records. |
| Purchase orders on Starter | Order from suppliers, approve by amount and see what is still to come. Included in Growth. |
| User limit reached | You have used all {limit} users in your plan. Everyone keeps working. To add more, choose a larger plan. |
| Branch limit reached | Your plan includes {limit} branches. A larger plan gives you room for more. |
| Trial ends in a few days | Your trial ends on {date}. Subscribe to keep working. Your records are kept either way. |

In the iPhone and Android app, show no purchase button and no link to buy until the store rules are checked and the owner agrees.

## Measuring

The website has no analytics, and the privacy policy says so. Sign-ups by plan can already be counted from the product's own records. Counting visits needs a decision, a consent notice and a change to the policy.
