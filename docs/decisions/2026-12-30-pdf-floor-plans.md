# Floor plans that are PDFs work like pictures

Date: 2026-12-30. Status: ✅ Decided (that they work), 🟡 Default (how). Affects: §7.2, §7.21, §9.

A third of the floor plans in the ads (52 of 159 on this day) are PDFs. They
could only be opened outside the app, and furniture could not be put on them,
because a browser cannot show a PDF as a picture. The household wants every
plan to work.

- The server draws the PDF's first page as a PNG with PDFium when a page asks
  for it. All 52 plans had one page and could be drawn. The server does it, not
  the browser, because the landlords' servers do not let a web page read their
  files, and because AI must measure on the same picture as the member sees.
- Nothing is stored: a plan at an address does not change, so the browser keeps
  the picture for 30 days.
- The PDF can still be opened from the floor plan's row.
- Tilted 3D pictures still cannot be measured: a line in one part of such a
  picture is another length than in the rest.
