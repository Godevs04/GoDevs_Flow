# Test on real phones

23 steps for one Android phone and one iPhone, about an hour each. Use a test business, never a real one.

**Status: not performed on any phone.** The simulator has shown parts of it on an iPhone 17 only. Do not write "passed" for a step nobody did.

| | Android | iPhone |
|---|---|---|
| Phone model and system version | | |
| App version and build | | |
| App identifier (`com.godevsflow.app`, or with `.dev` or `.staging` for a test build) | | |
| Server address | | |
| Tested by, date | | |
| Result: steps passed, failed, not done | | |

## Before you start

- **Android:** needs an Android build. This computer cannot make one; it needs Android Studio, or the Expo build service with your account.
- **iPhone:** needs a build signed with your Apple Developer account.
- Computer and phone in the same Wi-Fi, with the API started so that the phone reaches it, or a test server with HTTPS.
- A business on the **Growth** plan with two branches, 20 items, one supplier and one approved order for 10 pieces. An owner and a storekeeper who may use one branch only.
- Two packaged products with a barcode.

### Installing the test app

| | Android | iPhone |
|---|---|---|
| 1 | Sign the Expo tool in to `teamgodevs`. Check with `eas whoami`; this computer shows `taatom` today | The same |
| 2 | Run `eas init` in `apps/mobile` once | The same project |
| 3 | Set `EXPO_PUBLIC_API_URL` of the `preview` build to the test server. It must be HTTPS | The same |
| 4 | `eas build -p android --profile preview` makes a file to install | Add the phone with `eas device:create`, then `eas build -p ios --profile preview` |
| 5 | Open the link on the phone and allow installing from this source | Open the link. If the app does not start, switch on Developer Mode under Settings → Privacy & Security |

These builds are for testing and are not sent to a store. They need the owner's accounts, so none has been made.

**Differences to watch.** Android: the Back button and gesture on every form (it must not lose entries silently), the permission asked again after "Don't allow", a small and cheap phone. iPhone: Face ID, "Allow limited photos", the notch and the bar at the bottom.

## Steps

Write pass or fail for each phone, with a photo of every failure.

| # | Do this | Expected | Android | iPhone |
|---|---|---|---|---|
| 1 | Sign in with a wrong password, then the right one | A clear message, then the home page | | |
| 2 | Sign in to a **Starter** business | "Not part of your plan", no price. Deleting the account can be reached | | |
| 3 | Change the branch | The figures change | | |
| 4 | As storekeeper, look for the other branch's receipts and bills | Not to be found | | |
| 5 | Add an item by scanning its barcode | Camera asks for permission once, reads within 2 seconds, number is right | | |
| 6 | Refuse the camera, then type the barcode | Typing works | | |
| 7 | Scan in poor light and on a curved packet | Note how long it takes | | |
| 8 | Add a photo with the camera and one from the gallery | Both appear, the right way up | | |
| 9 | Add an item with sizes S, M and L | Three variants | | |
| 10 | Change the price, then open an old bill | The old bill is unchanged | | |
| 11 | Receive 6 of the 10 ordered pieces | Stock +6, order "partly received" | | |
| 12 | Receive the other 4 | Order complete | | |
| 13 | Receive goods without an order, with a photo of the bill | Saved, the photo opens | | |
| 14 | Enter the same bill number again | The app shows the first receipt and asks | | |
| 15 | On both phones, save the same delivery at the same moment | One receipt | | |
| 16 | Turn on flight mode and press Save | A message, nothing lost | | |
| 17 | Turn it off and try again | One receipt, not two | | |
| 18 | Close the app while it is saving, then open it | It says whether the receipt was saved | | |
| 19 | Have the owner disable the storekeeper in the web app (Users), then enable them again | The storekeeper's phone asks to sign in again | | |
| 20 | Open a cash shift with ₹500, sell for cash, take ₹100 out | Expected cash is right | | |
| 21 | Close it with ₹10 too little | It asks for a reason | | |
| 22 | Leave the app for 10 minutes | It asks for face, fingerprint or code, if switched on | | |
| 23 | Set the largest text size and look at steps 5, 11 and 20 | Everything can be read and pressed | | |

**Stop the test and report at once** if stock or money is wrong, a delivery is saved twice, or another branch's data appears.
