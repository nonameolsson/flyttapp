---
name: Flyttapp
description: A household's ticket wallet for finding a rental home, one coupon per listing.
colors:
  carrier-navy: '#14295a'
  on-navy: '#ffffff'
  navy-muted: '#b4c0dc'
  jet-red: '#c62a26'
  on-jet-red: '#ffffff'
  stock-grey: '#e3e7ee'
  coupon-white: '#ffffff'
  ink: '#141c2b'
  slate: '#4a5670'
  rule-grey: '#c3c9d4'
  carbon-purple: '#4b2a7a'
  stamp-green: '#1d7a43'
  slip-tint: '#fbeaea'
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
rounded:
  sm: '3px'
spacing:
  xs: '0.25rem'
  sm: '0.5rem'
  md: '0.75rem'
  lg: '1rem'
components:
  button-primary:
    backgroundColor: '{colors.jet-red}'
    textColor: '{colors.on-jet-red}'
    typography: '{typography.label}'
    rounded: '{rounded.sm}'
    padding: '0.6rem 1.1rem'
  button-danger:
    backgroundColor: 'transparent'
    textColor: '{colors.jet-red}'
    rounded: '{rounded.sm}'
    padding: '0.6rem 1.1rem'
  button-link:
    backgroundColor: 'transparent'
    textColor: '{colors.carrier-navy}'
    typography: '{typography.body}'
    padding: '0'
  input:
    backgroundColor: '{colors.coupon-white}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    padding: '0.55rem 0.65rem'
  app-header:
    backgroundColor: '{colors.carrier-navy}'
    textColor: '{colors.on-navy}'
    padding: '0.85rem 0.75rem 0'
  coupon:
    backgroundColor: '{colors.coupon-white}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
  coupon-stub:
    textColor: '{colors.carbon-purple}'
    typography: '{typography.carbon-large}'
    width: '4.25rem'
  warning-slip:
    backgroundColor: '{colors.slip-tint}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
    padding: '0.55rem 0.75rem'
---

# Design System: Flyttapp

## Overview

**Creative North Star: "The Ticket Wallet"**

Every listing is a coupon in the household's ticket wallet, drawn from the jet-age airline ticket: a carrier-navy shell with a jet-red rule beneath it, coupon-white stock on a cool stock-grey ground, figures typed in carbon purple, labels in condensed airline caps, facts in hairline-ruled boxes. The score sits in a stub torn off by a dashed perforation with die-cut notches, and a listing's state is stamped on the coupon in outlined rubber-stamp caps rather than hidden in a colour pill.

The wallet belongs to no town. Nothing in the system names a place, a coastline or a regional palette; the same coupons carry any listing from any source. The voice stays calm: the stamps report, they do not shout, and the only loud colour is jet red, kept for the main action, the header rule and warnings.

Rejected: photo cards with a blue score pill, glossy property-portal gloss, bank-cold dashboards, playful illustration, drop shadows, coloured side bars on warnings.

**Key Characteristics:**

- Navy header with brand in tracked caps, tabs beneath, a 4px jet-red rule under it.
- One coupon per listing: score stub, dashed perforation with punch notches, ticket body.
- Carbon-purple monospace numerals for every filled figure (score, rent, rooms, m², slider values, breakdown cells).
- State as rubber stamps, data labels as tab caps.
- Flat paper: keylines and dashed rules, never shadows.
- Light and dark both follow the device.

## Colors

A ticket-office palette: navy carrier, jet red, white stock and one carbon ink, with green kept for good news.

### Primary

- **Carrier Navy** (#14295a): header shell, coupon keylines and fact-box rules, links and focus ring (the `accent` and `keyline` roles), the sign-in wallet ground, the authored chevron. Dark: shell #0d1a3d, links and focus lifted to #9db4ec, keylines #51628f.
- **Jet Red** (#c62a26): primary buttons, the 4px rule under the header, error text and borders, warning stamps and the warning slip border. Dark: #c8342d for fills, #ff7a70 for error text and stamps.

### Secondary

- **Carbon Purple** (#4b2a7a): every typed figure. Dark: #c3adf0.
- **Stamp Green** (#1d7a43): the "strong match" stamp and success messages. Dark: #6fd39b.

### Neutral

- **Stock Grey** (#e3e7ee): page ground. Dark: linen-board navy #0a1128.
- **Coupon White** (#ffffff): coupons, cards, fieldsets, inputs. Dark: #151f3d.
- **Ink** (#141c2b): body text. Dark: #e9ecf4.
- **Slate** (#4a5670): muted text, box labels, count line, idle tab caps. Dark: #a3adc6.
- **Rule Grey** (#c3c9d4): card borders, input borders, table rules, perforation on narrow pages. Dark: #2f3b5e.
- **Navy Muted** (#b4c0dc): idle header tabs and sign-out link on navy. Dark: #9fabcb.
- **Slip Tint** (#fbeaea): warning slip and danger-button hover fill. Dark: #3a1a24.

### Named Rules

**The Carbon Rule.** Every filled figure is typed in Courier Prime 700, carbon purple; the score is always carbon purple, whatever its value. Colour never grades the score; stamps do.

**The Jet Red Rule.** Jet red is for the main action, the header rule and things that need attention. It is never a decorative accent.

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
- **Label** (700, 0.75rem, 0.12em, uppercase): stub and fact-box labels; the feed count line 0.8rem at 0.08em; badges and stamps 0.85rem; form labels in condensed 700 at 0.02em, sentence case.
- **Carbon Large** (700, 1.9rem, 1.05): stub score; 2.5rem on the listing detail.
- **Carbon** (700, 1rem): fact-box values, slider outputs, breakdown cells.

## Layout

Phone first, single column. `main` is capped at 46rem with 1rem / 0.75rem / 2rem padding; the header bar and tabs align to 44.5rem. From 64rem the feed widens to 72rem (header 70.5rem) and lays coupons two side by side for comparing. Sign-in, onboarding and email confirmation use `main.narrow` (26rem, one coupon on the navy wallet, 3rem top margin; 1.5rem on screens under 30rem).

Spacing runs on 0.25 / 0.5 / 0.75 / 1rem; coupons stack 0.5rem apart, cards 0.75rem. Forms are grids with 0.75rem gaps; `.row` is an auto-fit grid of 10rem minimum columns. Feed controls (weights, filters) are folded `details` that share a row and take the full width when open. Under them a count line in caps says how many listings show of how many, how many are new and when listings were last fetched; the hidden and not-interested counts are dashed tab-cap toggles.

The coupon is a two-column grid: a 4.25rem stub, then the body. The body floats an optional photo top right, then the title (an `h2`), two meta lines, one wrapping row of stamps, a three-box fact row (Hyra kr/mån, Rum, M², up to 24rem wide, rent box wider) and a foot of source badges with the coupon's actions on the right. The whole coupon is the tap target: the title link stretches over it, and the stub, breakdown and foot sit above it. Focus draws a 3px accent ring inside the keyline.

## Elevation & Depth

Flat. There are no shadows anywhere. Depth comes from stock on ground (coupon white on stock grey), navy keylines, dashed perforations and the navy shell.

**Shadow Vocabulary:** none.

**The Paper Rule.** Coupons are paper, not panels: separate them with keylines, rules and ground, never with `box-shadow`.

## Shapes

One radius: 3px (`--radius`), on coupons, cards, inputs, buttons, badges, stamps, photos and slips. Borders do the form work: 1px navy keyline on coupons and fact boxes, 1px rule grey on cards and inputs, 2px dashed navy on the stub perforation, 2px dashed rule grey under a narrow page's h1, 2px solid currentColor on stamps.

The coupon carries die-cut punch notches: a CSS `mask` of two radial gradients (0.45rem radius) centred on the perforation at top and bottom edges.

## Components

### Buttons

Ticket-counter buttons: condensed caps, 0.95rem, 0.08em tracking, 0.6rem 1.1rem padding, 3px radius.

- **Primary:** jet-red fill, white text. Hover darkens to 85% red in black, active 70%; disabled at 45% opacity. Background transitions in 120ms ease-out.
- **Danger:** transparent with an error-red outline and text; hover fills with slip tint.
- **Link:** plain body text in the accent colour, underlined at 0.18em offset, no padding. Used for sign out (navy muted in the header).

### Inputs

Coupon-white field, 1px rule-grey border, 3px radius, 0.55rem 0.65rem padding, body font. Hover darkens the border to slate; focus turns it to the accent with the 2px outline at 0 offset; `aria-invalid` turns it error red. Labels are condensed 700 stacked over the field. Selects drop the native arrow for the authored chevron.

### Disclosure and chevron

`summary` drops the browser marker for one authored SVG chevron (12x8 path, 2px stroke in navy, lifted navy in dark), rotated -90deg when closed and turning in 150ms ease-out. The same chevron sits in every select.

### Navigation

Navy header: brand in tracked caps and a sign-out link on one bar, tabs below in condensed caps (navy muted, white on hover). The current tab is white with a 3px white underline. Focus inside the header is outlined in white. The 4px jet-red rule closes it.

### Cards and fieldsets

Coupon-white, 1px rule-grey border, 3px radius, 1rem padding. Feed controls are `details.card` with the padding on the `summary` (0.6rem 0.85rem, at least 2.75rem tall), so the whole folded card is the tap target.

### Badges (tab caps)

Condensed caps 0.85rem, 0.08em, slate text, 1px rule-grey outline, 3px radius. Used for sources and data labels. A dashed outline marks missing data.

### Stamps

Outlined rubber stamps: condensed caps 0.85rem at 0.1em, 2px currentColor border, 3px radius, rotated -3deg, no fill. Red for "over budget" and "too far"; green (`.stamp.good`) for "strong match", shown when the score meets the user's alert threshold; navy (`.stamp.status`) for where an application stands; navy with a 10% tint (`.stamp.new`) for "new". A coupon carries one verdict stamp: a red warning always wins over "strong match".

### Warning slip

A full slip: slip-tint fill, 1px error-red border on all four sides, ink text, 0.55rem 0.75rem padding. Inside a coupon body (scam flags, spec 7.9) it shrinks to 0.35rem 0.6rem and 0.85rem text.

### Signature: the coupon

The listing coupon (`li.coupon`). Coupon white, 1px navy keyline, 3px radius, punch-notch mask. The stub holds a "Poäng" label and the carbon-large score, split from the body by a 2px dashed navy perforation. The body has the condensed caps title, slate meta lines (area, type, distance; posted and available dates), the three ruled fact boxes in carbon, and a foot of source badges plus a dashed missing-data badge. The stub is a button: it opens a score breakdown under the fact boxes (factor, carbon value, weight; "saknas" for missing data), and so does the missing-data badge. The foot ends in two tab-cap actions, Spara (navy) and Dölj (slate), each at least 2.75rem tall; Dölj marks the listing not interested and offers undo. Missing figures are a dashed "saknas" tab inside the fact box. A set-aside listing (hidden or not interested) shown on request turns to stock grey with a dashed keyline, text at full strength. An optional 4.5 x 3.5rem photo floats top right.

## Do's and Don'ts

### Do:

- **Do** type every figure in Courier Prime 700, carbon purple (#4b2a7a; #c3adf0 dark).
- **Do** show state as an outlined stamp rotated -3deg: red for warnings, green for strong match.
- **Do** mark missing data with a dashed badge, never with a blank or a zero.
- **Do** draw warnings as full slips with a 1px error-red border on all sides and slip-tint fill.
- **Do** separate surfaces with keylines (1px navy on coupons, 1px rule grey on cards) and dashed perforations.
- **Do** keep jet red (#c62a26) for the primary action, the header rule and warnings.
- **Do** use the authored chevron for summaries and selects.
- **Do** let light and dark follow the device; every token has a dark value.

### Don't:

- **Don't** add `box-shadow` or any lifted elevation.
- **Don't** colour the score by value; it is always carbon purple.
- **Don't** put a coloured side bar on a warning, card or coupon.
- **Don't** use any radius other than 3px.
- **Don't** use browser default markers or arrows for disclosure and select.
- **Don't** tie the look to one town: no place names, local landmarks or regional palettes in the system.
