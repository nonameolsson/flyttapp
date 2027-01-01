# Nothing is fetched from Qasa or Boio until they have given permission

Date: 2027-01-01. Status: ✅ Decided. Affects: §5, §7.1, §7.10, §7.22.

Qasa's terms forbid automated collection, and Boio's forbid copying or
distributing its content without written permission. The app had checked only
robots.txt for Qasa, and had read Boio's terms as not forbidding it. Both are
paused under Admin > Hämtning (`source_pause`) until each has said yes in
writing. Homes already in a household's list stay.

The public page, the setup and "Det här kan appen" no longer name the two, and
the form for a search area says that they are paused (`area_sources_paused`).
When one is turned on again, take that line away or change it, do the
same with the texts on landlords at Boio (`area_landlords_via_boio`), and name
the source on those pages again.
