# 19 · Reply to App Review, guideline 2.1

Apple asked for more information on version 1.0 (build 5). This is an information request; no fault in the app was named. Apple did not ask for a new build. The owner chose to send a newer one, build 6, with the iPhone Duo layout fix and clearer messages for refused sales.

**Two causes found on 26 December 2026:** the notes field held one sentence instead of our [review notes](10-APP-REVIEW-NOTES.md), and the sign-in given to Apple was the Employee account, which sees only attendance and leave.

## What the owner does

1. Record the video below on the iPhone.
2. App Store Connect, the rejected version, **Reply to App Review**: paste the reply and attach the video.
3. Press **Resubmit to App Review** (or "Submit for review").

The notes and the Owner sign-in are filled in already. Do not attach a video from a simulator: Apple asks for a real phone.

## The video, two to three minutes

Before: install build 6 from TestFlight (it must be the same build that is sent to Apple), update iOS to the newest version, switch on Do Not Disturb, and sign out of the app. Close the app completely. The user "Recording Test" for step 11 exists since 27 December; its sign-in is on the owner's computer in `~/GoDevsFlow-review/recording-test.txt`. If the video has to be made again after step 11, add the user again on the web: sign in as the Owner of **GoDevsFlow Review Demo**, open Users, role Employee. Never delete one of the five prepared accounts: Apple needs them.

Start the recording from Control Centre (the round record button), with the microphone off.

| # | Show | About |
|---|---|---|
| 1 | The home screen of the phone. Open GoDevsFlow and let the opening play | 10 s |
| 2 | Sign in as the Owner | 15 s |
| 3 | Home: today's sales. Scroll once | 10 s |
| 4 | Work, New sale. Search "tea", add it, open checkout, choose Cash, complete | 30 s |
| 5 | Open the bill, share the PDF, close the share sheet | 15 s |
| 6 | Work, Products. Add an item, tap the barcode button and allow the camera when asked. Scan any packet, then go back | 20 s |
| 7 | Work, Purchase orders. Open the waiting order and scroll through it. **Do not approve it:** it is the only one, and Apple is asked to try that | 10 s |
| 8 | Profile, Help & support | 5 s |
| 9 | Profile, **Delete account**: type the password and the business name, press **Close this business**. The date appears. Then press **Keep the business** | 25 s |
| 10 | Sign out. Sign in as "Recording Test" | 15 s |
| 11 | Profile, **Delete account**: type the password and DELETE, press **Delete my account**. The app returns to the sign-in page | 20 s |

If step 9 is recorded, always finish it with **Keep the business**. Otherwise the review business is erased after 30 days.

Passwords are hidden by dots. Do not show other apps or messages. Watch the video once before sending it.

## The reply

```text
Hello,

Thank you for the review. Here is the information you asked for. The same text is now in the Notes field. We also corrected the sign-in there: it was a limited employee account before, and it is now the Owner account, which can open everything.

1. SCREEN RECORDING
Attached. It was made on a physical iPhone. It starts with opening the app and shows signing in, a sale, sharing the bill, scanning a barcode, a purchase order, and both ways of deleting an account.
- Registration: the app has none. A business gets its account outside the app, and its owner adds the staff.
- Account deletion: Profile > Delete account. A staff member's account is deleted at once. The owner closes the whole business: it is erased after 30 days, and the owner can cancel this on the same screen.
- User-generated content: nothing is public or shared between businesses. Item names, photos and records are seen only by the staff of the same business. Requests to our support team are seen only by that team.
- Paid content: the app sells nothing. What a business can use depends on the plan it has agreed with us outside the app. The Owner account can open all of it.

2. PURPOSE AND AUDIENCE
GoDevsFlow is a business tool for small and medium businesses in India, such as shops, and for their staff. It is made for any such business, not for one particular company or organisation. Many of them keep bills, stock and dues in separate notebooks and do not know what is left on the shelf or who still owes them money. GoDevsFlow keeps sales, stock, purchases, expenses and staff records in one place. The app lets owners and staff bill at the counter, receive goods, check stock and approve requests from a phone, on the same records as our web service.

3. HOW TO USE IT
Sign in with the Owner account in App Review Information. No code or extra step is needed. All data is invented.
- Home shows today's sales.
- Work > New sale: search "tea", add it, open checkout, choose Cash, complete the sale. No real payment is taken.
- Open the bill and share the PDF.
- Work > Purchase orders: open the waiting order and approve it.
- Work > Products: add an item, with a barcode from the camera if you like.
The sign-ins for the other roles (branch manager, cashier, inventory manager, employee) are in the Notes field. Each role sees only its own work. No sample files are needed.

4. EXTERNAL SERVICES
The app talks only to our own server, https://api.godevsflow.com. Behind it we use Render (server hosting), Neon (database), Sevalla object storage (files and photos) and Brevo (email). Vercel hosts our website, whose privacy, terms, contact and password pages the app opens in the browser. Sign-in is our own. The app has no advertising, analytics, tracking or AI service, and no payment processor. Barcodes are read on the phone.

5. REGIONS
The app works the same everywhere. It is made for businesses in India: amounts are in Indian rupees, tax is Indian GST, and the language is English.

6. REGULATED INDUSTRY AND PROTECTED MATERIAL
The app is a record-keeping tool. It is not a bank, a lender or a payment service, and gives no medical, legal or financial advice. "Cash", "UPI" and "Card" at checkout only record how a shop's customer paid. A pharmacy can note the patient and doctor on its own bill as part of its sales record. The app contains no protected third-party material.

7. IN-APP PURCHASE
None. GoDevsFlow is sold directly by us to businesses for use by their employees (guideline 3.1.3(c)). The app shows no prices and has no links to buy anything.

Kind regards,
The GoDevsFlow team
```

## Where this was checked

- Sign-up is not in the app; deletion is in `apps/mobile/src/app/delete-account.tsx`.
- No advertising, analytics, crash reporting or AI package is in `apps/mobile/package.json`.
- "Forgot your password?" and the legal pages open the website.
- The Owner sign-in worked on the live server on 26 December 2026. Its trial ends on **8 January 2027**: set the business to Active in the console if the review is still open then.
