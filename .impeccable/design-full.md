---
name: Flyttapp
description: A household's key ring for finding a rental home, one key tag per listing.
colors:
  walnut-shell: '#3a2a22'
  on-shell: '#fbf3e6'
  shell-muted: '#cdb9a3'
  lamp-amber: '#e0a43c'
  terracotta: '#b04a2b'
  on-terracotta: '#ffffff'
  linen: '#efe6d8'
  stock: '#fffaf2'
  ink: '#2b211c'
  umber: '#65564a'
  rule: '#d8cab6'
  wine-carbon: '#7a2e3a'
  stamp-green: '#3f6e2f'
  brick-error: '#b3261e'
  slip-tint: '#f8e4dc'
  window-light: '#f2b84b'
  drawing-ground: '#ffffff'
  drawing-room: '#1a5fb4'
  drawing-room-text: '#123f78'
  model-floor: '#dcc49a'
  model-outside: '#b9c4ab'
  model-unknown: '#dcdbd8'
  model-wall: '#f1ebdf'
  model-cut: '#4a3a31'
  model-piece: '#8a5f47'
typography:
  display:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '2rem'
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: '0.04em'
  headline:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.2rem'
    fontWeight: 700
    letterSpacing: '0.04em'
  title:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.2rem'
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: '0.03em'
  brand:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.25rem'
    fontWeight: 700
    letterSpacing: '0.14em'
  body:
    fontFamily: "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '0.75rem'
    fontWeight: 700
    letterSpacing: '0.12em'
  carbon-large:
    fontFamily: "'Courier Prime', 'Courier New', monospace"
    fontSize: '1.9rem'
    fontWeight: 700
    lineHeight: 1.05
  carbon:
    fontFamily: "'Courier Prime', 'Courier New', monospace"
    fontSize: '1rem'
    fontWeight: 700
  public-sentence:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: 'clamp(2.2rem, 1rem + 4.5vw, 5rem)'
    fontWeight: 700
  public-headline:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: 'clamp(2.1rem, 1.4rem + 2.6vw, 3.6rem)'
    fontWeight: 700
  public-sign-wall:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: 'clamp(2.6rem, 6vw, 5rem)'
    fontWeight: 700
  public-sign-shared:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: 'clamp(1.6rem, 3vw, 2.4rem)'
    fontWeight: 700
  public-sign-large:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.6rem'
    fontWeight: 700
  public-sign:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.35rem'
    fontWeight: 700
  public-score-shared:
    fontFamily: "'Courier Prime', 'Courier New', monospace"
    fontSize: 'clamp(4.5rem, 11vw, 9rem)'
    fontWeight: 700
  public-score:
    fontFamily: "'Courier Prime', 'Courier New', monospace"
    fontSize: 'clamp(5rem, 9vw, 7.5rem)'
    fontWeight: 700
  public-score-compact:
    fontFamily: "'Courier Prime', 'Courier New', monospace"
    fontSize: '2.6rem'
    fontWeight: 700
rounded:
  sm: '3px'
spacing:
  xs: '0.25rem'
  sm: '0.5rem'
  md: '0.75rem'
  lg: '1rem'
components:
  button-primary:
    backgroundColor: '{colors.terracotta}'
    textColor: '{colors.on-terracotta}'
    typography: '{typography.label}'
    rounded: '{rounded.sm}'
    padding: '0.6rem 1.1rem'
  button-danger:
    backgroundColor: 'transparent'
    textColor: '{colors.brick-error}'
    rounded: '{rounded.sm}'
    padding: '0.6rem 1.1rem'
  button-link:
    backgroundColor: 'transparent'
    textColor: '{colors.walnut-shell}'
    typography: '{typography.body}'
    padding: '0'
  input:
    backgroundColor: '{colors.stock}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    padding: '0.55rem 0.65rem'
  app-header:
    backgroundColor: '{colors.walnut-shell}'
    textColor: '{colors.on-shell}'
    padding: '0.85rem 0.75rem 0'
  key-tag:
    backgroundColor: '{colors.stock}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
  key-tag-stub:
    textColor: '{colors.wine-carbon}'
    typography: '{typography.carbon-large}'
    width: '4.75rem'
  warning-slip:
    backgroundColor: '{colors.slip-tint}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    padding: '0.55rem 0.75rem'
---

# Design System: Flyttapp

## Overview

**Creative North Star: "The Key Ring"**

Finding a home ends with a set of keys, so every listing is a key tag on the household's key ring. The tag is paper stock with chamfered corners and a punched hole, a dashed perforation between the score stub and the body, and the address on a street sign. Figures are typed in carbon, labels are set in condensed caps, facts sit in hairline-ruled boxes, and a listing's state is stamped on the tag in outlined rubber-stamp caps. When the household signs a contract, that tag fills with the shell colour and carries a key.

Around the tags is a home: a shell header with a rule beneath it like lamplight under a door, a house-key mark whose window lights up when something good happens, and sign-in pages drawn as a front door that opens.

The ring belongs to no town. Nothing in the system names a place, a coastline or a regional palette. The voice stays calm: stamps report, they do not shout. The loud colours are the action colour (main buttons, warnings) and the light (the rule and the window).

Rejected: photo cards with a score pill, glossy property-portal gloss, bank-cold dashboards, playful illustration, drop shadows, coloured side bars on warnings, travel metaphors (the first version was an airline ticket wallet; it did not say "home").

**Key Characteristics:**

- Shell header with the house-key mark and brand in tracked caps, tabs beneath, a 4px rule in the scheme's light colour.
- One key tag per listing: chamfered corners, punched hole with a keyline ring, score stub, dashed perforation, body.
- Addresses on street signs: ink plate, stock letters (inverted in dark).
- Carbon monospace numerals for every filled figure.
- State as rubber stamps, data labels as tab caps.
- Flat paper: keylines and dashed rules, never shadows.
- Four colour schemes, chosen per device; light and dark follow the device.

## Colors

Four schemes set the same tokens (`src/app.css`, `[data-theme]`), each in light and dark. The choice is a cookie per device (`src/lib/theme/theme.ts`, Settings > Enhet), so the first paint is right. The frontmatter lists Lampljus light.

### Schemes

- **Lampljus** (`lamp`, default): walnut shell #3a2a22, lamp-amber rule #e0a43c, terracotta action #b04a2b, linen ground #efe6d8, warm stock #fffaf2, wine carbon #7a2e3a. Dark: shell #1f1612, ground #17110e, stock #241b16, links amber #e8b872, carbon #f0a9b4.
- **Grön dörr** (`door`): front-door green shell #1f4a3d, brass rule #c79a3e, brick action #b23a2b, oat ground #ebe5d8. Dark: shell #12302a, ground #0e1a17, links brass #d9b864.
- **Skymning** (`dusk`): dusk-blue shell #2d3557, apricot rule #e08a5a, clay action #b04a30, warm off-white ground #efe7e1, violet carbon #5b3a8a. Dark: shell #1b2140, ground #121528, links apricot #f0b48a.
- **Marin** (`navy`): the original navy #14295a and jet red #c62a26 on stock grey #e3e7ee.

### Tokens

- **Shell** (`--color-shell`, `-text`, `-muted`): header, summary band, sign-in ground, a signed key tag.
- **Rule** (`--color-rule`): the 4px rule under the header and the summary band.
- **Action** (`--color-action`, `-text`): primary buttons and attention counts.
- **Light** (`--color-light`): the logo's lit window and the warm room behind the open door. Never text.
- **Accent / keyline**: links, focus, tag and fact-box keylines.
- **Carbon**: every typed figure.
- **Error, success, warn tint**: warnings, the strong-match stamp, the warning slip.
- **Ground, stock, ink, muted, border**: page, paper, text, secondary text, card and input borders.

Every scheme meets WCAG AA for text on stock and ground, white on the action colour, and shell text on the shell, in light and dark.

### Named Rules

**The Carbon Rule.** Every filled figure is typed in Courier Prime 700 in the carbon colour; the score is always carbon, whatever its value. Colour never grades the score; stamps do. Tables of travel times are the exception: only the member's own mode is carbon, so it reads first.

**The Action Rule.** The action colour is for the main action and things that need attention. It is never a decorative accent.

**The Light Rule.** The light colour is lamplight: the header rule, the logo's window, the lit room. It never carries text.

## Typography

**Label Font:** Barlow Condensed (500, 700), fallback Arial Narrow. Airline-grotesk caps for headings, tab heads, coupon titles, labels, buttons, badges and stamps.
**Body Font:** Barlow (400, 500, 700), fallback system-ui. Plain reading text, inputs, meta lines.
**Carbon Font:** Courier Prime (700), fallback Courier New. Typed figures only.

All three are self-hosted from `static/fonts` (latin and latin-ext subsets).

### Hierarchy

- **Display** (700, 2rem, 1.15, 0.04em, uppercase): page h1. On narrow sign-in pages the h1 is tracked to 0.14em and sits above a dashed perforation.
- **Headline** (700, 1.2rem, 0.04em, uppercase): h2, and in 0.95rem form legends and summaries.
- **Title** (700, 1.2rem, 1.2, 0.03em, uppercase): coupon title.
- **Brand** (700, 1.25rem, 0.14em, uppercase): wordmark in the header; header tabs use 1.05rem at 0.08em.
- **Body** (400, 1rem, 1.5): text, inputs; meta lines at 0.85rem, small text at 0.875rem.
- **Label** (700, 0.75rem, 0.12em, uppercase): stub and fact-box labels; the feed count line 0.8rem at 0.08em; badges and stamps 0.85rem; a key tag's actions and next-step button 0.9rem at 0.08em (an action without an outline is underlined in the text colour, as muted caps without a line are labels); form labels in condensed 700 at 0.02em, sentence case.
- **Carbon Large** (700, 1.9rem, 1.05): stub score; 2.5rem on the listing detail.
- **Carbon** (700, 1rem): fact-box values, slider outputs, breakdown cells.
- **The public page** (`/welcome`, spec 7.22) has a larger scale of its own, because it is read by someone who has not met the app: the sentence 2.2 to 5rem, headings 2.1 to 3.6rem in sentence case, the line on what the app does 1.15 to 1.5rem, the five problems' headings 1.6 to 2.2rem, street signs at 1.35rem (1.6rem for the home that comes first, up to 2.4rem between two people's scores, 2.6 to 5rem for Qasa and Boio), and scores 5 to 7.5rem (2.6rem on the phone's card over the sliders) and 4.5 to 9rem for two people's. Pages behind the sign-in never use these.
- **The five problems** on the public page (`Problems.svelte`) each stand beside the app's own thing that answers them, drawn as it looks in the app: a notification, a warning slip, a floor plan, the moving plan, a box label. Never an icon. The floor plan's labels are set in the drawing's own units (28 and 26, or 38 and 34 under 45rem), so what they say also stands as text under it. **What else the app helps with** is one paper strip on the shell (`AllHelp.svelte`), torn into the six statuses, each with its two or three strongest lines at 1.15rem and the rest in a `details`.

## Layout

Phone first, single column. `main` is capped at 46rem with 1rem / 0.75rem / 2rem padding; the header bar and tabs align to 44.5rem. From 64rem the feed widens to 72rem (header 70.5rem) and lays coupons two side by side for comparing. Sign-in, sign-up, onboarding and email confirmation use `main.narrow.door` (26rem, a front door on the shell ground, 3rem top margin; 1.5rem on screens under 30rem). The landlord share page and the privacy notice use plain `main.narrow`.

Spacing runs on 0.25 / 0.5 / 0.75 / 1rem; coupons stack 0.5rem apart, cards 0.75rem. Forms are grids with 0.75rem gaps; `.row` is an auto-fit grid of 10rem minimum columns. Feed controls (weights, filters) are folded `details` that share a row and take the full width when open. Under them a count line in caps says how many listings show of how many, how many are new and when listings were last fetched; the hidden and not-interested counts are dashed tab-cap toggles.

The key tag is a two-column grid: a 4.75rem stub (holding the punched hole), then the body. Where the tag is under 15.5rem wide (large text on a phone; a container query, so the text's size counts) the stub is torn off along the top instead, and under 12rem the photo has a row of its own. The body floats an optional photo top right, then the title (an `h2`), two meta lines, one wrapping row of stamps, a three-box fact row (Hyra kr/mån, Rum, M², up to 24rem wide, rent box wider) and a foot of source badges with the coupon's actions on the right. The whole coupon is the tap target: the title link stretches over it, and the stub, breakdown and foot sit above it. Focus draws a 3px accent ring inside the keyline.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from stock on ground, keylines, dashed perforations and the shell.

**Shadow Vocabulary:** none.

**The Paper Rule.** Key tags are paper, not panels: separate them with keylines, rules and ground, never with `box-shadow`.

## Shapes

One radius: 3px (`--radius`), on key tags, cards, inputs, buttons, badges, stamps, photos and slips. Borders do the form work: 1px keyline on key tags and fact boxes, 1px rule on cards and inputs, 2px dashed keyline on the stub perforation, 2px solid currentColor on stamps.

The key tag is cut by a CSS `mask`: two 45° linear gradients chamfer the left corners (0.95rem along the diagonal) and a radial gradient punches a 0.36rem hole in the stub. The tag's background draws the matching keylines (diagonals and the hole's ring), so the border follows the cut.

## Components

### Buttons

Counter buttons: condensed caps, 0.95rem, 0.08em tracking, 0.6rem 1.1rem padding, 3px radius.

- **Primary:** action fill, white text. Hover darkens to 85% action in black, active 70%; disabled at 45% opacity. Background transitions in 120ms ease-out.
- **Danger:** transparent with an error-red outline and text; hover fills with slip tint.
- **Link:** plain body text in the accent colour, underlined at 0.18em offset, no padding. Used for sign out (shell muted in the header).

On touch screens every hover style is left out (`@media (hover: hover)`), so a tapped button does not stay tinted; the press shows through `:active` instead (secondary buttons tint 18% keyline, danger the slip tint). Buttons have no grey tap flash and their labels cannot be selected by a long press.

### Inputs

Coupon-white field, 1px border in the field colour (`--color-field`: the muted ink at 75% over the ground, at least 3:1 in every scheme; the paler rule colour is for cards and dividers only), 3px radius, 0.55rem 0.65rem padding, body font. Hover takes the border to the text colour; focus turns it to the accent with the 2px outline at 0 offset; `aria-invalid` turns it error red. Labels are condensed 700 stacked over the field. Selects drop the native arrow for the authored chevron.

On touch screens text fields and selects are at least 16px, so iOS does not zoom in when one gets focus. Double-tap zoom is off everywhere (`touch-action: manipulation` on the page). Pinch-zoom stays on in a browser tab and is off in the installed app, which keeps its pages at one size; there only photos at full size (`dialog[data-zoomable]`) and the map enlarge, and text follows the phone's own text size instead, up to double (`src/lib/zoom/page-zoom.ts`, `src/app.html`).

### Disclosure and chevron

`summary` drops the browser marker for one authored SVG chevron (12x8 path, 2px stroke in the accent colour), rotated -90deg when closed and turning in 150ms ease-out. The same chevron sits in every select.

**Fold with an answer** (`Fold.svelte`, the listing page): the subject's name in condensed caps with the chevron at the far end, a carbon count when there are several, and under the name its answer in body type (0.95rem, two lines at most; three on a small phone, six with enlarged text). The answer folds away as the detail grows, in the same 220ms, so the rows below never jump. A link elsewhere on the page opens a fold with `show()`: at full height at once, so the scroll lands on its name, and the focus goes with it. The whole row is the target, 44px at least. Folds in a row share a sheet with a 1px rule between them; the dashed perforation is kept for a change of kind. Two levels are the most: a fold in a row holds no fold, but shows what it has or has a button that says what it does. A page row (`row`) is a fold that holds folds: its name is 1.2rem, its content runs edge to edge on a slightly darker paper, and it may carry one alert line in the error colour under the answer, only for something found; it stays when the row is open. The **Now card** is the page's one box with a 2px keyline border: a small label, a heading, one full-width button and quiet links under it.

**Row icon** (`RowIcon.svelte`): in a fixed menu whose rows look alike and always mean the same (Vi, Flytten, the six page rows of a home), each row has a 24px line icon drawn like the tabs' (1.75 stroke) in the text colour, centred on the row, with the chevron at the far end. Always beside the name, decorative to a screen reader, and for every row of a group or none, and never the same as a tab's icon. No coloured tiles: the action colour is for what needs attention. No tick on the shield, which would say that the home is checked. Not on lists of homes (the photo does that work), headings, text buttons or facts. With much enlarged text the icon gives its room to the words.

### Navigation

On a wide screen, a shell header: the house-key mark and brand in tracked caps, a doorbell that opens the notification list, and a sign-out link on one bar, tabs below in condensed caps (Hitta, På gång, Vi: grouped by the job being done, `src/lib/nav/tabs.ts`; Admin is an entry under Vi, for admins) (shell muted, shell text on hover). The current tab has a 3px underline. Focus inside the header is outlined in shell text. The 4px rule in the light colour closes it. While the page scrolls, the brand bar scrolls away and the tabs and rule stay pinned at the top (CSS `position: sticky` at minus the bar's height; no script, nothing that slides back in). A section menu's desktop column sticks just under them; on a phone it is one sideways row of names, underlined like the feed's views, pinned under the bar (not on a screen under 34rem high). The house-key mark is a key whose bow is a house; its window fills with the light colour for 1.4s when a listing is saved (`src/lib/theme/glow.svelte.ts`). The favicon and app icons use the same mark on Lampljus.

On a phone (under 40rem, or on its side: a low touch screen) the same header is two bars. At the top, 48px and the 4px rule, pinned: the key as a plain mark (or an arrow back on a page that is not a tab's own), the page's title in condensed caps (1.25rem, 0.04em) and the doorbell. The title stands in for the page's `h1`, which is then only read out; where the heading is a name (a listing, an area, a landlord) it stays on the page, the arrow says where it leads, and the title comes into the bar once the heading has scrolled away (`src/lib/nav/top-bar.ts`, one line per page). The sections of Sökning and of Admin share a title; the section menu says which one is open. Vi has no section menu on a phone: its own page lists what is under it, a row each with its answer (red only for what needs the member, never for a choice such as a silent computer), and each page there says its own name and has the arrow back. The arrow leads to the page it was opened from, by that page's name, and each tab opens where it was left. A link from one tab's page to another tab's own page (the costs from a home) opens it on top, with an arrow named after the page it came from in place of the title; it is not kept as that tab's place. On the feed, the bar also holds its two buttons as icons (ask, add). At the bottom, 56px over the safe area: the tabs, each a 24px line icon drawn like the doorbell (1.75 stroke, `TabIcon.svelte`) over its name, on the shell ground; the current tab is in shell text with a 3px bar at its top edge (a border, so high-contrast modes keep it) and focus is drawn inside the tab. Bars, icons and targets are in px: with large text the words grow into the room and a long title takes two lines. On a low screen (under 28rem high) the top bar scrolls away and the tabs are 44px, icon beside name. The viewing checklist has its own bottom bar and shows no tabs. Sign out is only under Vi > Konto. A dot on På gång says that something is due today, one on Vi that Nyheter has something unread or that a queue of the member's own is overdue. The tab bar comes last in the page, as on the screen, so the keyboard reaches it after the content. On a listing the household has not applied for, while its key tag's buttons are scrolled away or not yet wholly above the tabs, a 57px bar on the tabs holds write and save or change status, until the household's application comes into view or a field is being typed in. Once they have applied there is no bar: nothing is urgent, and the tag and the application hold the same buttons. While the bar shows, the page is 57px longer, so its last row ends above it. What floats at the bottom of the screen stands at `var(--dock)`, clear of the tabs; never place it with the safe area alone.

### Notification list

The doorbell (`InboxLink.svelte`) is a 24px line bell in shell muted, shell text when something is unread or the list is open; its count is a small 3px tag in the action colour with a carbon-type figure (at most "9+") and a 2px shell border, beside the bell's shoulder so it does not hide the bell. The list (`/notifications`) has its settings link beside the heading and groups notices by day under label-caps headings over a dashed perforation. Coming last days and viewings stand first, under "Snart". Each notice is a stock slip: the title in condensed caps, the body muted with the street in the text colour, and a last muted line with the time and the home's status in label caps. A new home's slip has a stub with its match typed in carbon behind a dashed perforation. Slips not opened yet carry the full keyline and a "Ny" stamp; one with nothing left to do loses its stock and is all muted. The whole slip is the tap target.

### Cards and fieldsets

Coupon-white, 1px rule-grey border, 3px radius, 1rem padding. Feed controls are `details.card` with the padding on the `summary` (0.6rem 0.85rem, at least 2.75rem tall), so the whole folded card is the tap target.

### Badges (tab caps)

Condensed caps 0.85rem, 0.08em, slate text, 1px rule-grey outline, 3px radius. Used for sources and data labels. A dashed outline marks missing data.

### Stamps

Outlined rubber stamps: condensed caps 0.85rem at 0.1em, 2px currentColor border, 3px radius, rotated -3deg, no fill. Error colour for "over budget" and "too far"; success (`.stamp.good`) for "strong match", shown when the score meets the user's alert threshold; accent (`.stamp.status`) for where an application stands; accent with a 10% tint (`.stamp.new`) for "new". A coupon carries one verdict stamp: a red warning always wins over "strong match".

### Warning slip

A full slip: slip-tint fill, 1px error border on all four sides, ink text, 0.55rem 0.75rem padding. Inside a coupon body (scam flags, spec 7.9) it shrinks to 0.35rem 0.6rem and 0.85rem text.

### Signature: the key tag

The listing key tag (`li.coupon`). Stock, 1px keyline, 3px radius, chamfered left corners and a punched hole (see Shapes). The stub holds a "Poäng" label and the carbon-large score, split from the body by a 2px dashed perforation. The body has the address on a street sign (ink plate, stock letters, condensed caps; it wraps as plates), a muted line with the area, type and distance, the three ruled fact boxes in carbon, one line with the total and the income, the stamps, the summary, and last a muted line with the posted and available dates and the source: what settles most homes comes first. The score, "Varför?" and the dashed count of missing data hang at the top of the stub, level with the hole (2.3rem) and the address, so the score is at the same place on every tag and stays put when the tag grows. The stub is a button that opens a score breakdown, which starts with a sentence on what raises and lowers the score. The foot holds the actions in one row: Dölj, then Spara, or once acted on the next step as a verb ("Lägg in visning") and Ändra, each at least 2.75rem tall. A set-aside listing turns to ground colour with a dashed keyline. A signed listing's stub fills with the shell colour and shows a key with "Era nycklar". An optional 4 x 2.9rem photo floats top right, no taller than the address and the line under it. Rooms outside the member's wish are said in ink under the boxes. In Saved the tick to compare ends the stamps' row; a group's heading is 1.35rem, above the addresses' 1.2rem. The household finance tag (Ekonomi > Inkomster) uses the same tag. A settings form gets no tag above it: a tag earns its place by saying what the fields below cannot (a total, a derived limit, both members), never by repeating them.

### Map

The feed's other layout (Lista / Karta, a two-button strip beside the All / Saved / Hidden views). The base map is quiet: OpenFreeMap's vector style recoloured at runtime from the scheme tokens (`src/lib/map/style.ts`), so land is the ground colour, water a faint tint of the accent, roads muted, labels muted text with a ground halo, and points of interest are hidden. The pins carry the colour. A pin is a small key tag drawn on a canvas (`pin-image.ts`): chamfered left corners, a punched hole, a 1.5px keyline, the score in carbon, and a tail to the spot. Strong matches are filled with the light colour like the logo's window (their score in `--color-light-ink`, the scheme's daytime carbon, since the light colour does not darken), set-aside listings are ground colour with a dashed keyline, a signed home is filled with the shell colour. A "Ny" dot (accent, stock keyline) sits on a new listing's corner, and a small bookmark flag hangs from an acted-on one. The selected pin gets the 3px accent ring the key tag uses for focus; a hovered one a 2px ring. Clusters are larger tags with the count and, under it, the best score. Each search area's center is the house-key mark with its name, and the search radius is a 1.5px dashed ring in the accent colour. The household's own places are round accent discs with a symbol (briefcase, mortarboard, heart, star) and their name where there is room, under the homes' tags; round, so they are told from the tags without colour. A disc a tag would cover stands beside it with a 1.5px line to its spot (`place-marks.ts`), and places on top of each other share one disc with their number. Their names are cut at about 24 characters (14 when zoomed out), a tap shows the whole one on a paper plate with the way there, and the places out of view are named in a button beside Visa allt and Era platser. The same disc stands before a place's name in the travel times (`PlaceSymbol.svelte`). The names grow with the page's text size, up to 1.6 times. Default places stay small muted rings under the pins, named from zoom 13.

The selected listing's compact key tag (no photo, posting dates or source badges) sits in a bottom sheet on a phone: stock, a keyline, a grip, Visa mer and Stäng. The sheet opens low (score, street, facts and one line of travel times), so most of the map stays in view, and Visa mer or a drag up reveals the rest under it (the actions first, then stamps, cost, how the score adds up and all travel times) while what was there stays put; with little room (a small or sideways screen, large text) the tall sheet takes the whole map; it slides up in 240ms and can be dragged away. From 64rem the map takes the left and a 24rem column the right, with the full key tag on top and the other listings below as ruled rows (score in carbon, street name in condensed caps, rent and rooms, and a red mark when it closes within a week); hovering a row rings its pin and the reverse. Map controls are drawn as counter buttons with 2.75rem targets and a 1px keyline, flat like everything else.

Motion: switching layout only crossfades. Selecting a pin eases the map to it (300ms, decelerating); under `prefers-reduced-motion` the map jumps and the sheet does not slide.

### Floor plan

A floor plan lies on white in every scheme (`--color-drawing`), as some are black lines on nothing. What the app draws on it therefore keeps its colours in dark mode too: the measuring line is red (`--color-drawing-line`), rooms are blue (`--color-drawing-room`, their names `--color-drawing-room-text`). Furniture is the shell colour at 40%, so a wall shows through. Rooms and furniture have square corners, not the 3px radius, because they are drawn to scale. The chosen piece is lit in the light colour, with a 2px shell line around it, since amber alone does not show on white. Whatever is chosen is named under the drawing with four arrow buttons and "Flytta med ett tryck": nothing may need a drag. A piece too small for its name has it beside it. The drawing is at most about half the screen high (60% on a computer, where the tools stand to its right and the drawing stays while they scroll), so that what moves a thing is seen together with it.

The home in 3D (spec 7.21) stands on the same white, with colours of its own that no scheme changes (`--color-model-*`): a wooden floor, a green one outdoors, light walls whose cut is dark as on the drawing, built-in wardrobes a shade darker than the walls with dark lines between their doors, pale blue glass (`--color-model-glass`) in dark frames, and brown furniture. With the sun on, what it does not reach is dimmed and the lit floor stays warm and bright, and a small compass with a red needle stands in the lower left corner. The chosen piece is the light colour, as on the drawing. Where the ad's photos show a room, its floor and walls take the home's own colours instead, with boards, tiles and cupboard doors in their real size, drawn in shades of white and tinted. A room that no photo shows then has a grey floor (`--color-model-unknown`) and a dashed name. With the sun off, the light is set so that a floor lit by the sun has just the colour it is given.

### AI at work

`src/lib/ai-work/`, the only way to show AI. **The mark** (`AiMark.svelte`) is two four-pointed stars in the text's colour, 1.15em: still on a button that asks AI and beside a label on what AI made, twinkling (1400ms, the two in turn) while AI works. The word AI stays in the text where the mark is not on a button. **The line** (`AiWorking.svelte`) stands where the answer will come: the mark, what AI does, and pale rows (0.7rem, border colour) where a text will be. It waits 300ms before it shows. **The button** (`AiButtonLabel.svelte`) keeps its width while it works. **The late word** comes after 8 seconds, under a button (`AiSlow.svelte`) or in the line's own place, and after 30 where the wait is often most of a minute; its place is kept, so nothing moves. Never a percentage, a spinner or a layer that locks the page.

### Signature: the front door

Sign-in pages are a door on the shell ground: a frame (outline in shell text mixed 30% into the shell), a peephole, the app's name on a plate, and under the form a handle with a key tag beside a panel with a letterbox (pseudo-elements, keyline colour). When a sign-in link is sent, or a password sign-in succeeds, a door leaf (`.door-leaf`) swings open (rotateY to -95deg, 900ms) and the page behind is a room warmed by the light colour. The email link landing opens the same door while the session is set up.

### Colour scheme picker

Settings > Enhet: four options, each a small header, key tag and button drawn in its own scheme (`[data-theme]` on the option). Picking one repaints at once and saves on change.

## Motion

Small, once, and only to acknowledge something or to show where you went. Arrivals decelerate (`cubic-bezier(0.16, 1, 0.3, 1)`) and exits are quicker than entrances. Under `prefers-reduced-motion` nothing moves: pages crossfade, the door fades in 200ms, and the rest appears at once.

- **Page transitions** (view transitions, `onNavigate` in the (app) layout, `src/lib/motion/page-transition.ts`): the header, the phone's tab bar and a section menu hold still (only the open tab's mark moves in them); where the page beneath them crossfades it fades through, never showing two pages at once (old out in 60ms, new in after 40ms, 140ms). A page with an arrow lies on top of the page it was opened from: opening it slides it in from the right, the way back slides it out (2.5rem, 300ms on a wide screen). On a phone it is the whole page that moves: the new one covers the full width (280ms) while the one beneath shifts a quarter and dims to half, and the way back uncovers it (240ms), both on `cubic-bezier(0.32, 0.72, 0, 1)`, because the house curve would cross half the screen in its first frames. A tab or section change, also when the tab opens on a page deeper in, moves between pages that lie beside each other: on a phone the two pass side by side over the full width, the new one from the right when its tab is further on in the row and from the left when it is before, in step with the tab's mark (260ms, same curve; `tabWay()`). On a wide screen, under reduced motion and from a page outside the tabs it only crossfades. Admin's sections change at once, with no crossfade: they are gone through in a row, and the empty moment in the middle of it read as a flash. The section menu holds still within its tab; otherwise it moves or fades with its page. The top bar's titles change in 120ms, also under reduced motion. Swiping back from the screen's edge has already moved the page, so nothing plays after it. While a page moves, a tap on the bars ends the move and counts, and so does a tap on the page from 170ms on, when it is as good as in place; earlier taps on the page do nothing. Heavy work on the new page (a map) waits for `atRest()` (`src/lib/motion/at-rest.ts`). A tapped key tag stays pressed (keyline tint) until its page is here. Filters on the same page do not transition. Browsers without view transitions just change the page. The page that moves is the root snapshot (the size of the screen), never `<main>`: a long feed's `<main>` is many screens tall, slow to capture on a phone, and sat far from the new page's position, so it flew past instead of fading.
- **The tab's mark travels** (`src/lib/motion/tab-mark.ts`): when another tab opens, its mark sets off from the old tab and slides to its place, taking on its width (260ms, `cubic-bezier(0.32, 0.72, 0, 1)`), so the eye sees which way it went. A second tap sends it on from where it is. It is the same in the main tabs, the phone's section row (which glides along to bring the section into view), the desktop's section column (the filled stub slides under the names), the feed's Lista / Karta, the moving plan's views and the members' switch on Ekonomi. The names change colour in 150 to 160ms. The stubs between a phone and a computer only change colour. Every tab draws its own mark in `::before`; put `{@attach travellingMark}` on a new row of tabs. The tab rows are shown live during a page transition, never as a fading picture, or the mark would be seen twice. Under reduced motion it is in place at once.
- **The tab's icon answers** (phone): once, when its tab opens, each with what it is: the magnifying glass sweeps, the list's tick is drawn, and the second person steps up beside the first (at most 480ms). Not under reduced motion, nor when the app starts.
- **The street sign travels** (wide screens): opening a listing from the feed carries the tag's address sign to the listing's heading (340ms) and back again; the lines under the heading wait until it lands. Not under reduced motion, nor on a phone, where the sliding page carries its heading along.
- **Score breakdown:** tapping the stub unfolds the breakdown under the tag (240ms in, 160ms out) and its rows are typed in one after another (30ms apart, at most six).
- **A photo opens** (`PhotoViewer.svelte`, `src/lib/listings/photo-flight.ts`): it grows out of its small picture, whose crop opens on the way and whose place on the page stays empty (280ms), and goes back into the small picture of the photo last shown (240ms), both on the sliding pages' curve. The shell's dark fades in under it (200ms); the keys come once it is dark (120ms) and leave first (70ms), and the dark waits 60ms for them, so their words never lie on the page's. What lies on the small picture (the number of photos) fades with it (70ms) and comes back once it is home (120ms). Dragged down, the photo keeps its strength, the keys are gone after 50px and only then the dark thins, so the page comes into view; let go, it goes home from there. A photo whose large file is still loading shows its small picture in its place, and can be swiped past from the first moment. A double tap enlarges it 2.5 times around the finger (220ms, same curve); fingers lead it without easing, and it closes from the size it has. A flick down (over 0.5px per ms, from 24px) closes. The one-time swipe hint leans the photos aside (900ms), so the edge of the next one shows. The dialog is closed before the way back starts, so taps and focus are on the page. When the small picture is not in view, or a number opened the photo, the viewer only fades. Under reduced motion it appears and disappears at once.
- **The public page** (`/welcome`, spec 7.22) alone moves for its own sake, because it is met once, by someone who does not know the app. Its focal moment is that the lamp is lit: the logo's window, then light over the shell (1200ms) and along the rule from the left (900ms), and the example tags drop onto the rule and swing on their holes (900ms, 130ms apart), stamped as they settle. The sentence and the button are there from the start. It plays for a first visit, not for someone who comes back with answers or with Back, and it ends at the first change of an answer. The light is weak enough for the smallest text on it to keep 4.5:1 in every scheme. With a mouse the light then leans towards the pointer. Further down each section shows its own thing as it is in life, once, as soon as its upper edge is on the screen, so that nobody scrolls past empty paper (`arrive()` in `src/lib/motion/arrive.ts`): street signs are hung up from their upper edge (520ms, 25ms apart), the six stamps of the list of everything are pressed down in the order they happen (90ms apart; they are headings, so they are never hidden), the tag's two ends come in from their own sides while their scores count up (800ms and 1000ms), and the light spreads again at the end. Headings and running text never wait. When a slider puts another home first, its sign is hung up (420ms), the others glide to their places (420ms), and a stamp that is earned lands (320ms). Without JavaScript only the lamp plays; under reduced motion nothing moves and the light is simply on. Pages behind the sign-in never use these.
- **Disclosures** (`details`) open and close by height where the browser can size to `auto` (`interpolate-size`); the chevron turns.

- **AI at work:** the mark twinkles, and over a floor plan that is read a band of lamplight goes back and forth (2600ms each way, multiplied onto the drawing so that its lines stay dark, under everything that can be dragged; it stands still while something is). When AI found something the band goes down once more (900ms) and the line or the rooms come behind it (250ms each). These are, with Pull to refresh, the only motions that go on until an answer comes. Under reduced motion nothing moves; they dim and brighten (2400ms).
- **Door opens:** 900ms, after a link is sent or on the way in after a password (the redirect waits 800ms).
- **Saved:** the key tag swings on its hole (700ms, ±1.6deg, `cubic-bezier(0.16, 1, 0.3, 1)`) and the logo's window lights.
- **Swipe:** on a touch screen the feed's key tag follows the finger sideways (right saves, or shows again in Hidden; left hides). The space it leaves says what letting go will do: dashed keyline and muted label until a third of the tag's width (72 to 128px), then filled, action colour to the right and accent to the left (in dark mode a quiet border-coloured fill, since the accent there is amber). A quick flick counts from 56px. Let go early and the tag returns (220ms); a tag that leaves the list goes on out (160ms). Under reduced motion it still follows the finger, but nothing plays after it. A side with nothing to do gives at most 10px. When a tag leaves the list, the ones below glide up (160ms, `src/lib/motion/close-up.ts`).
- **Sheets** (phone, `src/lib/sheet/drag.ts`): a bottom sheet follows the finger, growing up to its tall height and sliding down below its low one; the bar always drags, the content when a scroll would do nothing. Let go, it settles at the nearest height (240ms) or goes away (160ms); a flick goes one stop on. A tall sheet always folds before it can be put away. From low, a pull of a third of its height (at most 120px) puts it away: from there its Stäng or Klar is filled in the action colour and the content pales to 40%. The nearest homes' list can't be pulled away; its Stäng av gets a dashed outline instead. Past the last stop it gives at most 16px. A tall filter sheet has a full-width Klar at the bottom, and on screens under 38rem high it is always tall. Under reduced motion it follows the finger and then stands at its stop at once. The grip (`Grip.svelte`) is a 2.5rem by 0.25rem bar in the muted text colour, and a tap on it makes the sheet tall or low.
- **Stamp lands:** "Ny" and "Bra matchning" stamps on new listings land once per tab (320ms, scale 1.35 to 1; `src/lib/motion/land-once.ts`), not again when you come back to the feed.
- **Pull to refresh** (installed app, feed): a tag follows the finger out from under the header with growing resistance, its sign turning with the pull; let go, it settles (240ms) and the sign turns until the answer, then it goes back up (160ms). Under reduced motion the sign stands still and the words say it.

## Do's and Don'ts

### Do:

- **Do** type every figure in Courier Prime 700 in the carbon colour.
- **Do** show state as an outlined stamp rotated -3deg: error colour for warnings, success for strong match.
- **Do** mark missing data with a dashed badge, never with a blank or a zero.
- **Do** draw warnings as full slips with a 1px error border on all sides and slip-tint fill.
- **Do** separate surfaces with keylines (1px keyline on tags, 1px rule on cards) and dashed perforations.
- **Do** keep the action colour for the primary action and attention, and the light colour for lamplight only.
- **Do** set every colour through the tokens, so all four schemes and dark mode follow.
- **Do** use the authored chevron for summaries and selects.
- **Do** let light and dark follow the device; every token has a dark value.

### Don't:

- **Don't** add `box-shadow` or any lifted elevation.
- **Don't** colour the score by value; it is always carbon.
- **Don't** bring back travel cues (boarding passes, airline liveries); the metaphor is home.
- **Don't** put a coloured side bar on a warning, card or coupon.
- **Don't** use any radius other than 3px (the hole and peephole are circles; things drawn to scale on a floor plan are square).
- **Don't** use browser default markers or arrows for disclosure and select.
- **Don't** tie the look to one town: no place names, local landmarks or regional palettes in the system.
