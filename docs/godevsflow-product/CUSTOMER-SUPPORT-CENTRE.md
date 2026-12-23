# Customer support centre

Today support is one email address, plus a strong existing feature: an owner can grant TeamGoDevs read-only access for a limited time, fully audited. The centre builds on that.

## What customers see

**Help** in the main menu, a help icon on each screen, and a link inside error messages that carries the request id.

| Part | Contents | Phase |
|---|---|---|
| Help centre | Searchable articles, built from the existing 23-chapter user guide after review | P1 |
| Contextual help | Articles for the current screen | P1 |
| Tickets | Create, attach, reply, reopen, rate | P1 |
| Email | `hi@godevsflow.com` replies join the ticket | P1 |
| Phone | Shown only when a number is set in platform settings | P1 |
| Status page | Hosted separately, so it works when the product does not | P1 |
| Live chat | With real availability | P2 |
| Guided troubleshooting, tutorials | | P2 |
| AI assistant | | P3 |

Everything works in web and mobile. The phone app adds camera attachments and push alerts. A locked-out person can reach support from the sign-in page; a suspended business still can too.

## Tickets

**States:** new, open, waiting for customer, resolved, closed. A reply reopens a resolved ticket; a closed one can be reopened for 14 days (proposed).

| Item | Detail |
|---|---|
| Customer supplies | Category, subject, description, impact, attachments |
| Added automatically, shown to the customer | App version, screen, request id, plan |
| Visible to | The author; administrators see all of their organisation's tickets |
| Priority | Customer states impact; support sets priority |

## Support staff

Queue, assignment, internal notes (never sent to customers, with a clear visual difference), saved replies, escalation, categories, targets by plan, history and ratings, resolution times. New platform roles: support agent and support lead.

A ticket can **request** access; only the customer can grant it, using the existing time-limited, read-only grant.

## Live chat

- Shows "online" only when an agent has signed in and has capacity. Otherwise it says when to expect a reply and takes a message.
- Chat and tickets are **one conversation record**, so converting a chat loses nothing.
- Uses the existing live-update connection.

Build the conversation record in the product. Do not embed a third-party chat widget that would send tenant data elsewhere without a decision.

## AI assistant (P3)

- Answers only from approved articles, with links. If unsure, says so.
- May read the person's own settings and recent errors, within their permissions.
- Suggests steps, drafts a ticket with the conversation attached, or hands over to a person at any time.
- Never says something is fixed unless a check proves it. Never changes data.
- Attachments and messages are treated as untrusted content, not instructions.

## Data (proposed)

Conversations, messages, attachments, categories, targets and ratings, each tied to an organisation and protected like other tenant data. Internal notes sit in a separate table that customer routes never read. Attachments use the existing private storage, type checks and 10 MB limit, plus virus scanning before staff open them.

Platform staff reach tickets through platform routes with their own audit trail.

## Promises

No response time, "priority" or "24/7" claim appears until staffing and hours are approved (open decisions 18 to 20). Targets can be measured internally from day one.

## Acceptance

- A customer of business A cannot open, search, guess or receive any part of business B's conversation or files.
- With no agent online, no screen says "online".
- An internal note never appears in customer API replies, emails or notifications (tested).
- An unset phone number shows nothing, not a placeholder.
