# Warning signs are worked out on load, and spare landlords' homes

Date: 2026-12-24. Status: 🟡 Default. Affects: §7.2, §7.4, §7.9, §8.

Scam warnings come from fixed rules (issue #298). What the rules find is not
stored: it is worked out from the title, text, sources and rent each time, so
an ad that changes keeps no old warning. Only what members decide is stored, in
`scam_flag`. A checked sign is named by its kind and the ad's words, so new
words make a new sign.

- The rules read only homes entered by a member, from Facebook or from Qasa.
  A catalog landlord's homes, and Boio's, are let by companies with their own
  rules; a warning on them would teach the household to skip warnings.
- "Money before a viewing" needs a payment and a viewing named together.
  A deposit before moving in, or rent paid in advance, is how renting works.
- A plan to work abroad is why many let their home, and so is being there
  ("while I am abroad"). Only saying outright that they are away now, or being
  unable to meet or show the home, is a sign. Checked against the Qasa ads we
  have: some honest ones still say outright that the landlord is abroad, and are
  labelled until a member says they have looked into it.
- The rules prefer to miss a sign over flagging an honest ad. Reading the whole
  ad's meaning is for the AI step (issue #21).
- The low rent moved from the rent comparison into the signs, so it is said
  once. A catalog landlord's home with a low rent therefore carries no warning.
