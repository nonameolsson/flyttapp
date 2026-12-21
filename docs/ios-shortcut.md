# The iPhone shortcut

Safari has no Web Share Target, so on iPhone and iPad an iOS Shortcut sends a
post to Flyttapp (spec 5). It opens `/listings/new?text=<the text>`, the same
address Android's share sheet uses. The member checks the form and saves.

The entry form (`/listings/new`, under "Snabbare från Facebook") shows how to
make the shortcut by hand, on iPhone and iPad only. With
`PUBLIC_IOS_SHORTCUT_URL` set it shows a button that installs a ready-made one
instead.

## Make the shortcut

In the Shortcuts app on an iPhone, iPad or Mac:

1. Create a shortcut called Flyttapp and turn on **Show in Share Sheet** in its
   details.
2. In the **Receive** block at the top, choose Text and URLs from Share Sheet,
   and under **If there's no input** choose **Get Clipboard**.
3. Add **URL Encode** with the Shortcut Input.
4. Add **Open URLs** with `https://<this installation>/listings/new?text=`
   followed directly by the URL Encoded Text.

## Share it as a link

Share the shortcut and choose **Copy iCloud Link**. Set the link as
`PUBLIC_IOS_SHORTCUT_URL` in Vercel for the environment whose address the
shortcut opens: production and staging need one each.

The link opens in Safari, not in the installed app, so the member signs in
there once. What was shared is kept through sign-in for an hour
(`src/lib/server/return-path.ts`).
