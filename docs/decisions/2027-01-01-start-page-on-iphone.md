# The app shows its own start page on iPhone

Date: 2027-01-01. Status: 🟡 Default. Affects: §9.

An iPhone with the app on its home screen could still start on a blank colour:
it reads the splash picture only when the app is added, so an app added earlier
never gets it, and the picture does not cover a first page that is slow. The
service worker now shows the same picture as a page of its own while the first
page is on its way. It is used only when the app is opened from an iPhone's home
screen. Asking every member to remove and add the app again was the alternative,
but that signs them out, turns notifications off and loses what is not sent.
