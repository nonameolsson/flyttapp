# Voice mode is "talk and see", with Soniox in the EU

Date: 2027-01-01. Status: ✅ Decided (the way it works and the service), 🟡 Default (the rest). Affects: §9, §10, later §7.19 and §7.21.

A member talks freely and sees the result on the screen, with short spoken
answers. Packing boxes comes first, then placing furniture. A full spoken
conversation, as in the Claude app, was turned down for now: it costs 10 to 25
times more per hour and adds little when the hands are busy.

- **Soniox turns speech into text.** Claude's API takes no sound, and an app on
  an iPhone's home screen may not use the browser's speech recognition
  ([WebKit 225298](https://bugs.webkit.org/show_bug.cgi?id=225298)). Soniox
  says that it keeps neither sound nor text and does not train on them. Only
  its EU service is used. Claude still does the understanding.
- **The sound goes from the browser straight to Soniox**, with a key that works
  for one connection. The app's server never receives it.
- **The phone's own voice reads the answers**, which costs nothing and sends
  nothing. The microphone is off meanwhile, or the app would hear itself.
- **One microphone is kept open** until the page is left: an installed app on an
  iPhone asks for permission again each time it is opened
  ([WebKit 327237](https://bugs.webkit.org/show_bug.cgi?id=327237)).

First comes only a test page for admins (Admin > AI), since nobody has yet tried
how well Swedish is heard or how an iPhone behaves. The privacy notice is changed
before members get voice mode.
