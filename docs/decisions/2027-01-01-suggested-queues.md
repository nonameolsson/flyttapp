# Suggest only queues whose rules have been read

Date: 2027-01-01. Status: 🟡 Default. Affects: §7.14, §7.10, §8.

Queue time counts only from the day one joins, so Us > Queues now lists queues
in the household's areas that a member is not in (issue #222).

- "Has a queue" means that the time registered with the landlord decides who
  gets a home, whatever the landlord calls it. Heimstaden says it has no
  traditional queue but goes by the registration date, so it counts. Landlords
  that say they choose freely, such as Trianon and Victoriahem, do not.
- What a landlord's own page does not say stays "not known" and is not
  suggested. A wrong suggestion costs a member a registration for nothing.
- Landlords for students only are left as "not known", as the app does not ask
  who studies. So is Sveafastigheter, whose queue counts only in Stockholm and
  Visby: the catalog has one answer per landlord.
- How often a place must be renewed is stored only where the landlord's page
  says it, and fills in the form of someone who picks that landlord. Otherwise
  the answer is "don't know" (`housing_queue.never_renew` is false without an
  interval), and the queue says that no reminder comes. Queues noted before this
  keep "not needed", as the form then said that an empty field meant that.
- On a queue that is due, logging in leads and "I've renewed" follows: the claim
  silences the warning for a whole interval, so it can also be undone.
- "Not interested" is the member's own and stays when they change household.
- No notification. Someone who waits for years wants quiet in between.
