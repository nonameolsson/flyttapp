# Stena Fastigheter's own first-come homes are a source

Date: 2026-12-24. Status: 🟡 Default. Affects: §5, §7.10.

Stena advertises some homes on its own "Mina sidor", where they go to whoever
applies first, so an early alert matters more than for queue homes. The app
reads the list that page loads. Its hosts publish no terms for using them. If
Stena asks for it to stop, an admin pauses the source.

- An area gets the homes in its own municipality only. The list names regions,
  neighbourhoods and postal towns, so the adapter holds a table of the places
  where Stena says it has homes. A place outside it is logged, never guessed.
- Photos are left out. Their addresses are signed and stop working within an
  hour, so saved ones would be broken most of the time.
- Homes that are not open to everyone are left out, as for the other landlords.
- Stena is not marked as letting by queue, and only homes that the list marks
  as first come say so.
