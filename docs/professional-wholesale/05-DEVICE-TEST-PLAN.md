# Test plan for a real iPhone and a real Android phone

For the person who holds the phone. **Not done on any real phone yet.** The simulator and automatic tests do not count as a pass here.

- Use the demo or test business, never a customer's.
- Write **pass**, **fail** or **not done**, with a photo of each failure. Leave nothing empty.
- Growth is needed for the phone app, Professional for the steps marked P.
- The new steps need the new server and a new app build. Both wait for the owner's yes.

| | iPhone | Android |
|---|---|---|
| Model, system version | | |
| App version and build | | |
| Business and plan | | |
| Tested by, date | | |

## Both phones

| # | Step | What must happen | iPhone | Android |
|---|---|---|---|---|
| 1 | Sign in, close the app fully, open it again | Still signed in, in the same branch | | |
| 2 | Leave it for a day, open it | Works or asks to sign in; never an empty screen | | |
| 3 | Sign out, press back | No data of the business is visible | | |
| 4 | Search an item by name, code and size | The right item, in about a second | | |
| 5 | Scan a barcode of a shoe box, of a milk pouch, a wrinkled one, in weak light | Found, or "not found" with the number | | |
| 6 | Scan the same code twice quickly | Counted as you meant it, not lost | | |
| 7 | Choose colour and size of a style | Free stock of each size is right | | |
| 8 | Look at stock of this and another branch | Only branches you may see | | |
| 9 | Make a bill with cash, then one with UPI | Number, amount and stock are the same on the web | | |
| 10 | Exchange a size; return a damaged pair | The old bill stays as it was; the damaged pair is not for sale | | |
| 11 | Switch the network off, then press Save | Told that nothing was sent; nothing is booked | | |
| 12 | Switch it off right after pressing Save, then "Check and finish" | Exactly one bill | | |
| 13 | Take a function from the plan in the console while the app is open | The screen closes or says that the plan does not include it | | |
| 14 | Sign in as a person of one branch | Other branches do not show, also not by an old notice | | |
| 15 | Add three photos to a style, change the main one, remove one | The same on the web | | |
| 16 | Expiry notices: choose app and mail, wait for the next day | One notice for a batch and step, not again every day | | |
| 17 | P: change a price in a list where approval is on | It waits. The old price counts until approved | | |
| 18 | P: order above the credit limit as a sales person | Refused, with a clear reason | | |
| 19 | P: keep free stock for a back order | The order shows it as kept | | |
| 20 | P: take goods of an order back | One credit note; what is owed goes down | | |
| 21 | Largest text size of the phone | Nothing is cut off that you need | | |
| 22 | Use the counter for 20 minutes | Not hot, not slow, battery fine | | |

## Only Android

| # | Step | What must happen | Result |
|---|---|---|---|
| A1 | Refuse the camera, then scan again | Explains it and leads to the settings | |
| A2 | Allow the camera "only this time" | Works, and asks again next time | |
| A3 | Close and far codes, curved bottles | The camera focuses by itself | |
| A4 | Back button in every form | Never loses entries without asking | |
| A5 | A small, cheap phone with an older Android | Starts, scans and bills | |

## Only iPhone

| # | Step | What must happen | Result |
|---|---|---|---|
| I1 | Refuse the camera, then scan again | Explains it and leads to the settings | |
| I2 | Lock with Face ID, if switched on | Opens after your face only | |
| I3 | Small phone and Pro Max | Buttons are not under the lower bar | |

## Verdict

| | iPhone | Android |
|---|---|---|
| Passed, failed, not done | | |
| Faults that stop a release | | |
| Signed, date | | |
