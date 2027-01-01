# A fold holds at most one more level of folds

Date: 2027-01-01. Status: 🟡 Default. Affects: §7.2, §7.3, §7.5, §7.6.

A home's page had folds inside folds inside its rows, in eight places. Design
guidelines advise against nesting folds at all
([GOV.UK](https://design-system.service.gov.uk/components/accordion)), and
designs with more than two levels of hidden content usually work poorly, since
people get lost between them
([Nielsen Norman Group](https://nngroup.com/articles/progressive-disclosure/)).

- **Two levels are the most.** The six rows stay, since each says its answer
  while closed, and so do the subjects in them.
- **What was on the third level is shown**, or comes with a button that says
  what it does: "Justera" for the cost estimates, "Skriv med AI" for the draft.
- **Who has to agree to a second-hand letting** moved from the check before
  signing to the second-hand rules. The check links there and keeps the ad's
  own words and "Be om bevis".
