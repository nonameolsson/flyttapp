# The page for helpers is kept on the helper's phone

Date: 2027-01-01. Status: ✅ Decided, but the two days are 🟡 Default. Affects: §7.19, §9, §10.

Helpers stand in stairwells and cellars, where a page that is reloaded without
reception was lost.

- The copy is made when the page opens, and what it says is renewed while the
  page is open. It says from what time it is.
- The price: a link that is turned off can still be read on a phone that has not
  had reception since. The members are told when they turn a link off.
- It works for at most two days after the phone last heard from the server, which
  covers a page opened the evening before. It is removed as soon as the phone
  learns that the link has ended, but a phone that never opens the page again
  keeps the copy, unread, until the browser clears it.
- The day the link ends is not in the copy: the page never says it, as it gives
  the day of the move away.
- Pages that a link opens do not install the app's service worker, which would
  download the whole app. The helpers' page has a small one of its own, only for
  its own addresses, that keeps about what the page itself is.
- Scanning a label without reception does not work on a helper's phone: the
  number is typed instead.
- A member's phone keeps no copy: it has the boxes' own page.
