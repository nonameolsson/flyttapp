# One member's rating counts when the other was not there

Date: 2027-01-01. Status: 🟡 Default. Affects: §7.3, §7.4, §7.15, §8.

Ratings are blind until both have rated. Someone who missed the viewing had
nothing to rate, so they never saw what the other thought (issue #407).

- **"I wasn't there" takes the place of a rating**: a column on
  `listing_rating`, not a table of its own. The database already shows the
  other's values to whoever has a row, so the blindness keeps one rule.
- **One rating is shown with its name**, never as the household's. On the
  compare page it can still be the best one.
- **Rating after seeing the other's is accepted**, and said beside the button.
  Forbidding it would punish a wrong tap.
- **"I was there" removes the answer** and hides the other's rating again.
- **The other member is told once that a rating is saved**, without its
  values. Changes are not told, and neither is "I wasn't there".
- **The notice follows the setting for what the other member does**, also when
  only important changes are wanted, as it asks the reader for something.
