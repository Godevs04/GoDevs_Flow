# 05 · Release test cases

These add to the app's own cases in [docs/mobile/06](../mobile/06-TEST-CASES.md). "Simulator" means the iOS simulator with a local server. **No case has been run on a real phone or on Android.**

| ID | Case | Expected | Result |
|---|---|---|---|
| REL-01 | Open the app for the first time | Correct icon and opening without a flash, then sign-in | Pass, iPhone simulator, 25 December 2026. Android: open |
| REL-02 | Phone's secure storage fails | Sign-in with a message, never stuck on the splash screen | Pass, automated |
| REL-03 | Each of the five review accounts signs in | Each sees only its own screens | Pass, API |
| REL-04 | Owner bills two items for cash | Invoice saved | Pass, iPhone and iPad simulator |
| REL-05 | Owner approves the waiting purchase order | Approved | Pass, API |
| REL-06 | Staff member deletes their account in the app | Erased on the server, signed out, email gone from the phone | Pass, simulator |
| REL-07 | Wrong password when deleting | Nothing deleted, clear message | Pass, automated |
| REL-08 | Staff member deletes their account on the website | Erased; can no longer sign in | Pass, browser |
| REL-09 | Owner closes the business, then keeps it | Date shown, then cancelled | Pass, browser and automated |
| REL-10 | Operator erases a closed business | Only that business's records and files go | Pass: all 18 demo businesses on a copy |
| REL-11 | Privacy, Terms and Contact links in the app | Pages open | **Blocked:** domain not registered |
| REL-12 | Legal pages on a 375 px wide phone | No sideways scrolling | Pass, browser |
| REL-13 | Search the built app for secrets | None | Pass: demo password, private keys and live payment keys not found |
| REL-14 | Privacy manifest and permission texts in the built app | Present and correct | Pass, simulator build |
| REL-15 | Scan a barcode with a real camera | Item added | Not run |
| REL-16 | Connection lost during a sale on a real phone | One sale only | Not run on a phone |
| REL-17 | Update from an earlier version | Still signed in | Not run |
| REL-18 | Install from TestFlight and Google internal testing | Works | Blocked: no signed build |
| REL-19 | Android: all main flows | Work | Blocked: never compiled |
| REL-20 | VoiceOver and TalkBack | All main flows usable | Not run |
| REL-21 | A new person follows the review notes | Completes them without help | Not run |
