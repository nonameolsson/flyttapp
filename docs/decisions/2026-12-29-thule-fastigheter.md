# Thule Fastigheter's homes are a source

Date: 2026-12-29. Status: 🟡 Default. Affects: §5, §7.10.

Thule lets about 330 homes in Simrishamn and more in five other municipalities.
Its site loads them with a script, so the vacancy page reader finds nothing
there. The app reads the same data as the site does, from the landlord platform
it runs on (Hogia). Neither host publishes terms for using them. If Thule asks
for it to stop, an admin pauses the source.

- The platform serves many landlords and tells them apart by the `Origin`
  header, so the app sends Thule's address there, and its own name as the
  client.
- An area gets the homes in its own municipality only. A town the app does not
  know is logged, never guessed.
- The rent is the advertised one, also when it holds a discount for the first
  years: Thule gives the discount only in the text, in its own words, which the
  listing shows.
- Homes only for students, the young or seniors are left out, as for the other
  landlords.
