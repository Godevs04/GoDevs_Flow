# Customer support: is it ready?

**The software is ready to try. Support itself is not running yet.** All four channels are switched off, and customers and
visitors are offered none of them. Software alone does not make support work: it needs people who read and answer, and a
working mailbox. Switch a channel on only when somebody is responsible for it.

## The four channels

| Channel | Built | Tested | Needed before switching on |
|---|---|---|---|
| **Requests** (tickets), with pictures and PDF | Yes | Yes, by automatic tests and by a walk through the screens | Somebody who reads the inbox every working day |
| **Chat** in the app | Yes | Yes, the same way | Support hours, and somebody at the inbox during all of them |
| **Booked calls** | Yes | Yes, the same way. No real call was made | Support hours, and somebody with a phone who calls at the booked time |
| **Email** | The app shows the address and sends notices. It does not fetch incoming mail | Notices: with a stand-in for the mail server only. No real mail was sent | A mailbox that somebody reads, and mail sending set up on the server and tried once |

The form on the public website is a fifth way in, for people without an account. Its messages arrive in the console under
**Enquiries**. They are kept even when mail is not set up.

## How a request travels

1. A customer opens **Help & support** in the menu, writes, and gets a number such as `SUP-000123`.
2. It appears in the console under **Customer support**, with the longest waiting first. If mail is set up, the support mailbox
   gets a notice.
3. Somebody takes it, sets the real priority and answers. Notes for the team stay with the team.
4. The customer sees the answer in the app and gets a short mail with a link. The mail does not contain the answer.
5. The customer writes back, or marks it as solved. Writing again within 14 days opens it again; after that, it is a new request.
6. A **closed** request can be opened again only by the team.

A **call** is asked for by the customer from the free times the server offers. The team confirms, moves, completes or
cancels it. Both sides see the state, and the customer gets a mail about changes if mail is set up.

## Operating model to approve

Nothing here is decided. Empty means that the owner decides.

| Question | Proposal | Decision |
|---|---|---|
| Support hours and time zone | Time zone India. Only hours that are really staffed | |
| Holidays | Enter the year's list before switching on chat or calls | |
| Who owns requests | One named person, and one who stands in | |
| Who owns chat | The person on duty in the support hours | |
| Who owns calls | Assign each call to one person when confirming it | |
| Who reads the mailbox | The same person as for requests | |
| Who answers website enquiries | Sales for Enterprise, support for general ones | |
| Internal target, urgent (hours) | | |
| Internal target, high (hours) | | |
| Internal target, normal (hours) | | |
| Internal target, low (hours) | | |

**Categories:** something is not working; how do I do something; plan, bills and payment; sign-in and users; my data; a
suggestion; something else.

**Escalation to approve:** whoever is on duty first, then the person responsible for the subject (product, billing), then the
owner. In the console this is done by assigning the request to that person and leaving a note. Nothing is passed on
automatically.

**Order for starting:** requests first, for one or two weeks. Then calls. Chat last, because it needs somebody present all the time.

## What customers see

- Only the channels that are on, and the hours. No response time is promised anywhere, and there is no 24-hour claim.
- Everyone who can sign in sees their own requests. The owner and administrators see those of the whole business.
- It works in the trial, on every plan, and after a trial or subscription has ended.
- Answers come from "GoDevsFlow support", without the name of the staff member.
- Outside the hours, chat is closed and offers a request instead, if requests are on.

Customers never see internal notes, the priority the team sets, who is assigned, or the internal targets.

## Limits

- Mail that a customer sends to the support address stays in the mailbox. It does not become a request in the console.
- The team gets a mail for a new request, chat, call or enquiry, and for the first message a customer writes after an answer.
  Further messages before the next answer bring no mail, so the inbox has to be looked at.
- Chat refreshes about every five seconds. It is not instant, and nobody is told by sound.
- A business that GoDevsFlow has suspended as a whole cannot sign in. It can only use the website form or the mailbox.
- The help screens are in the web app and the phone app. On Starter the phone app is not part of the plan, so its help screens
  are closed as well; the web has them.
- On the phone they were tried on an iPhone simulator only, not on a real phone and not on Android. Taking a photo with the camera
  was not tried. The phone shows an answer while the app is open; it has no push messages.
- Files: JPEG, PNG, WebP and PDF, up to 5 MB each, five with one message, 200 MB for each business. Files are checked for their
  type. They are not scanned for viruses.
- One person can have 20 unfinished requests. One business can have three planned calls.
- Times in the report and the targets count every hour, nights and holidays included.
- Enquiries stay until somebody decides how long to keep them. There is no automatic deletion.
- The staff role "Support" can only read. Answering needs the role Operator or Super admin.

## Decisions for the owner

1. Which channels start, and on which date.
2. Hours, holidays, and the people for each channel (table above).
3. The support address, and who reads it. Then send one test mail in each direction.
4. Internal targets, or none.
5. Whether the staff role "Support" should be allowed to answer. Today it may not.
6. How long enquiries from people who are not customers are kept. This belongs in the privacy notice.
7. Whether files need a virus scan before the public launch.
8. Whether Starter customers may use the help screens of the phone app, although the rest of the app is not in their plan. Today
   they may not.

## Switching on

1. In the console, open **Customer support → Settings** as a super admin.
2. Enter the mailbox, hours and holidays.
3. Switch on one channel and save.
4. Sign in as a test business, send a request, answer it in the console, and check that the answer arrives.
