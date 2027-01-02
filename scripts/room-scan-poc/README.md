# Room scan proof of concept

A small iPhone app that answers one question: how well does LiDAR measure a room?
It is not Flyttapp, shares no code with it and is not meant to be merged. See issue #434.

It scans one room with Apple's [RoomPlan](https://developer.apple.com/documentation/roomplan),
then shows a floor plan with the walls' lengths in a web page inside the app. Type what a
tape measure says and the page shows the difference. Nothing is sent anywhere, and no
pictures are saved.

## What you need

- An iPhone Pro or Pro Max, 12 Pro or later (only they have LiDAR), with iOS 17 or later
- A Mac with Xcode 26 or later, and Node.js 22 or later
- An Apple Account. [The free one is enough](https://developer.apple.com/support/compare-memberships):
  the app then stops opening after 7 days, and you press Run again

## Run it

1. In this folder: `npm install`, then `npm run sync` and `npm run open`. Xcode opens.
2. In Xcode, choose **Settings > Accounts** and add your Apple Account.
3. Click **App** at the top of the file list, then **Signing & Capabilities**. Choose your
   **Personal Team**. If Xcode says that the bundle identifier is taken, change it to
   something of your own.
4. Connect the iPhone with a cable and choose it at the top of the window. Press **Run** (⌘R).
5. The first time, the iPhone asks for two things. Turn on **Settings > Privacy & Security >
   Developer Mode**, and trust yourself under **Settings > General > VPN & Device Management**.

## Test it

1. Tap **Skanna ett rum** and walk slowly around the room, with the walls in the picture from
   floor to ceiling. Tap **Klar**, look at the model, then tap **Använd**.
2. Measure the same walls with a tape and type the numbers.
3. Tap **Kopiera resultatet** and paste it in the issue or the chat. It holds sizes only.

Try at least three rooms, one of them full of furniture. Issue #434's limit for going on is
that most walls are within 20 cm, or 10 cm once one wall has been measured.

## Without an iPhone

`npm test` tests the arithmetic. `npm run preview` shows the page on
<http://localhost:4173> with a made-up room.
