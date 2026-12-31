# Telge Bostäder, Sollentunahem and Sveafastigheter are sources

Date: 2026-12-24. Status: 🟡 Default. Affects: §5, §7.10.

Their vacancies come in the same JSON list as Simrishamns Bostäder's, so one
reader (`rental-object-list.ts`) serves all four. Their hosts have no
robots.txt, and the landlords' sites publish no terms for using them. If one
asks for it to stop, an admin pauses the source.

- Homes only some may rent (youth, student and senior homes, and those for the
  landlord's own tenants) are left out, as for Bostadsförmedlingen.
- Telge's few BoLotto homes are let by drawing lots. They stay, and their text
  says so, while the landlord counts as one that lets by queue.
- Sveafastigheter lets homes in about 50 municipalities. An area gets those in
  its own municipality only.
- People apply for Sveafastigheter's homes through HomeQ, whose terms forbid
  automated collection. The app reads only Sveafastigheter's own site and
  links to it.
