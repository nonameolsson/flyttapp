# A photo of each member in the landlord summary

Date: 2026-12-29. Status: 🟡 Default. Affects: §7.5, §10.

The household asked for a photo of the person in the application, in the PDF
and on the link. The rule that no documents are uploaded stays: the photo is an
exception because it is made to be shown to landlords, and the page says never
to add a picture of an ID document.

There is one photo per member, not one per household, since a landlord reads
about each person in a section of their own. It is a field group like the
others, so the household chooses each time, and nothing already sent changes.

The photo is kept in the database as a small JPEG rather than in Storage. The
functions that build a summary return it with the other chosen fields, so there
is no separate address that could outlive a revoked link, and a removed photo
leaves no file behind to clean up.
