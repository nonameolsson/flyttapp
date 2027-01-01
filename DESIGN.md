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
  headline-small:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '0.95rem'
    fontWeight: 700
    letterSpacing: '0.04em'
  tab:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '1.05rem'
    fontWeight: 700
    letterSpacing: '0.08em'
  body-small:
    fontFamily: "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.5
  meta:
    fontFamily: "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: '0.85rem'
    fontWeight: 400
    lineHeight: 1.4
  action:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '0.9rem'
    fontWeight: 700
    letterSpacing: '0.08em'
  count:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: '0.8rem'
    fontWeight: 700
    letterSpacing: '0.08em'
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
  public-problem:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: 'clamp(1.6rem, 1.35rem + 1vw, 2.2rem)'
    fontWeight: 700
  public-lead:
    fontFamily: "'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: 'clamp(1.15rem, 1rem + 0.7vw, 1.5rem)'
    fontWeight: 500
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

<!-- impeccable:design-map -->
Name: Flyttapp
Colors: primary: walnut-shell #3a2a22; secondary: wine-carbon #7a2e3a; tertiary: lamp-amber #e0a43c; neutral: on-shell #fbf3e6; primary: terracotta #b04a2b; secondary: stamp-green #3f6e2f (+10 more in the sidecar)
Fonts: Barlow Condensed (display, headline, title, brand, label); Barlow (body); Courier Prime (carbon-large, carbon)
Type sizes: display 2rem, headline 1.2rem, headline-small 0.95rem, title 1.2rem, brand 1.25rem, tab 1.05rem, body 1rem, body-small 0.875rem, meta 0.85rem, action 0.9rem, count 0.8rem, label 0.75rem, carbon-large 1.9rem, carbon 1rem; what is next on moving day alone is larger, read at arm's length: time 2.5rem, what 1.75rem; the public page (`/welcome`) alone has a larger scale (`public-*` above)
Spacing: xs 0.25rem, sm 0.5rem, md 0.75rem, lg 1rem
Radius: sm 3px
North Star: "The Key Ring"
Rules:
- The Carbon Rule. Every filled figure is typed in Courier Prime 700 in the carbon colour; the score is always carbon, whatever its value. Tables of travel times are the exception: only the member's own mode is carbon, so it reads first.
- The Action Rule. The action colour is for the main action and things that need attention.
- The Light Rule. The light colour is lamplight: the header rule, the logo's window, the lit room.
- The Paper Rule. Key tags are paper, not panels: separate them with keylines, rules and ground, never with `box-shadow`.
Don't:
- Don't add `box-shadow` or any lifted elevation.
- Don't colour the score by value; it is always carbon.
- Don't bring back travel cues (boarding passes, airline liveries); the metaphor is home.
- Don't put a coloured side bar on a warning, card or coupon.
- Don't use any radius other than 3px (the hole and peephole are circles).
- Don't use browser default markers or arrows for disclosure and select.
- Don't tie the look to one town: no place names, local landmarks or regional palettes in the system.
Do:
- Do type every figure in Courier Prime 700 in the carbon colour.
- Do show state as an outlined stamp rotated -3deg: error colour for warnings, success for strong match.
- Do mark missing data with a dashed badge, never with a blank or a zero.
- Do draw warnings as full slips with a 1px error border on all sides and slip-tint fill.
- Do separate surfaces with keylines (1px keyline on tags, 1px rule on cards) and dashed perforations.
- Do keep the action colour for the primary action and attention, and the light colour for lamplight only.
- Do set every colour through the tokens, so all four schemes and dark mode follow.
- Do use the authored chevron for summaries and selects.
- (+1 more)
Components (19): Buttons, Inputs, Disclosure and chevron, Navigation, Notification list, Cards and fieldsets, Badges (tab caps), Stamps, Warning slip, Map, Colour scheme picker, Primary Button, Danger Button, Link Button, Input, App Header, Stamps and Badges, Warning Slip, Key Tag
Map: src/app.css
Map: src/lib/theme/theme.ts
Map: static/fonts
Map: src/lib/theme/glow.svelte.ts
Map: src/lib/map/style.ts
Map: src/lib/motion/page-transition.ts
Map: src/lib/motion/land-once.ts
Full: .impeccable/design-full.md (read a section when you need its detail)
