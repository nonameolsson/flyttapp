# The iPhone shortcuts

There are two: one that sends a post to Flyttapp, and one that fills in a
landlord's application form.

## Sending a post to Flyttapp

Safari has no Web Share Target, so on iPhone and iPad an iOS Shortcut sends a
post to Flyttapp (spec 5). It opens `/listings/new?text=<the text>`, the same
address Android's share sheet uses. The member checks the form and saves.

The entry form (`/listings/new`, under "Snabbare från Facebook") shows how to
make the shortcut by hand, on iPhone and iPad only. With
`PUBLIC_IOS_SHORTCUT_URL` set it shows a button that installs a ready-made one
instead.

### Make the shortcut

In the Shortcuts app on an iPhone, iPad or Mac:

1. Create a shortcut called Flyttapp and turn on **Show in Share Sheet** in its
   details.
2. In the **Receive** block at the top, choose Text and URLs from Share Sheet,
   and under **If there's no input** choose **Get Clipboard**.
3. Add **URL Encode** with the Shortcut Input.
4. Add **Open URLs** with `https://<this installation>/listings/new?text=`
   followed directly by the URL Encoded Text.

### Share it as a link

Share the shortcut and choose **Copy iCloud Link**. Set the link as
`PUBLIC_IOS_SHORTCUT_URL` in Vercel for the environment whose address the
shortcut opens: production and staging need one each.

The link opens in Safari, not in the installed app, so the member signs in
there once. What was shared is kept through sign-in for an hour
(`src/lib/server/return-path.ts`).

## Filling in application forms

The Flyttapp shortcut (spec 7.20) is a file in `static/shortcuts/`, one for each
address the app has, since the address is built in: `flyttapp.shortcut` for
production and `flyttapp-staging.shortcut` for staging (`shortcutFor()` in
`src/lib/autofill/form.ts`). The key is not in the file: Shortcuts asks for it
when the shortcut is added.

It runs `scripts/autofill/read-form.js` on the page, sends the questions to
`POST /api/autofill`, and runs `scripts/autofill/fill-form.js` with the answer.
After changing either script, build and sign both files again on a Mac (iPhones
only take signed ones), and commit them:

```sh
sign() {
  node scripts/autofill/build-shortcut.mjs "$1" /tmp/unsigned.shortcut
  plutil -convert binary1 /tmp/unsigned.shortcut
  shortcuts sign --mode anyone --input /tmp/unsigned.shortcut --output "static/shortcuts/$2.shortcut"
}
sign https://flyttapp-kappa.vercel.app flyttapp
sign https://flyttapp-staging.vercel.app flyttapp-staging
```

Members who have the old shortcut keep it until they add the new one, so the
endpoint must go on answering what the old scripts send.
