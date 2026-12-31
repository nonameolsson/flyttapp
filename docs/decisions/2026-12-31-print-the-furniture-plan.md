# The furniture plan can be printed for the day of the move

Date: 2026-12-31. Status: 🟡 Default. Affects: §7.19, §7.21, §9.

On the day of the move everyone who carries asks where things go. The household has
already placed the furniture in the app (issue #349).

- One PDF for the whole home, not one per drawing: a piece that stands on the upper
  floor would otherwise be listed as not placed on the lower floor's paper.
- The server makes the picture, with `sharp` as a new dependency. A PDF can only hold
  JPEG and PNG, and one of the sources has its plans as GIFs. Hiding the furniture that
  is already drawn also needs the picture's pixels. Making it in the browser was not
  chosen, since the moving plan would then have to load the drawing only for this.
- Numbers never cover each other. This was tried with 60 pieces in a home of four rooms.
- A plan that is a page from a landlord often has the home as a small drawing among
  texts. It is cut out along the empty space around it, but only when it is less than
  half of what is drawn, so that a shed or a balcony on an ordinary drawing is never lost.
- What stands outside the rooms is said to do so. Guessing the nearest room was not
  chosen: a wrong room sends someone up the wrong stairs with a sofa.
- The signs for the doors are a file of their own, so that nobody prints them by mistake.
- The task is only added when the moving plan is made. A floor plan that gets its scale
  later gives the buttons at the foot of the plan, not a new task.
- The browser downloads the PDFs itself, and the server leaves a short-lived cookie that
  says how it went. A page cannot otherwise see that a download failed. Fetching the file
  in the page and saving it from there was not chosen: WebKit has open reports of such
  downloads not working in apps on an iPhone's home screen.
- The PDFs keep the standard fonts. Letters they lack are written with the nearest one
  ("ż" as "z") and emoji are left out. Alphabets other than the Latin one still become "?".
- After a design critique the same day, each sheet should do on its own: names on the
  drawing, the list on the same sheet in a small home, and the room's part of the drawing
  on its door sign. The numbers are not locked when something is printed. The papers have
  the time they were made instead, and the page says to print them again.
- The papers have a line for a phone number and the floor, but none for a door code. The
  app never stores one, and a paper that many carry should not ask for it.
- Someone whose sign-in has expired gets an error instead of the sign-in page, which the
  browser would save as the PDF. After signing in they come back to the page they left.
