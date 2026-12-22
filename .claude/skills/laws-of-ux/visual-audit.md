# Visual audit

The visual step of an Audit: a before and an after picture for every finding, on one page where the person ticks the findings to apply. Run it after the report, when the person asks for screenshots or before and after. It needs the UI running at a URL, and Playwright with Chromium.

1. **Write the findings as JSON** in a scratch folder outside the repo (or one the repo ignores):

   ```json
   {
     "target": "Settings page",
     "url": "http://localhost:3000/settings",
     "viewport": "1280x800",
     "colorScheme": "light",
     "findings": [
       {
         "id": 1,
         "severity": "High",
         "law": "Fitts's Law",
         "lawUrl": "https://lawsofux.com/fittss-law/",
         "title": "Close button is tiny and sits next to Delete",
         "where": "src/toolbar.ts:42",
         "wrong": "The close button's hit area is 16×16 px, 4 px from Delete.",
         "expected": "A 24×24 px close button, 16 px or more from Delete.",
         "selector": ".toolbar",
         "preview": { "css": ".toolbar .close { padding: 4px; } .toolbar .delete { margin-left: auto; }" }
       }
     ]
   }
   ```

   | Field | Meaning |
   | --- | --- |
   | `target`, `url`, `viewport`, `colorScheme` | What is audited and how to open it. A finding can set its own `url`, `viewport` and `colorScheme`. |
   | `id`, `severity`, `law`, `title`, `where`, `wrong`, `expected` | The finding as the report gives it: its number, level, law, title, place, What is wrong and Expected. |
   | `lawUrl` | The law's page, from its law file's Further reading. The page links the law's name to it. |
   | `selector` | The element to crop to and outline. The first visible match is used, so hidden copies are skipped. Leave it out for the whole viewport. |
   | `pad` | Pixels around the element in the crop. Default 48. |
   | `setup` | A JavaScript expression run before each picture: open a menu, fill a field. |
   | `preview.css`, `preview.js` | The fix, injected into the live page for the after picture. The source is not touched. |
   | `noPreviewReason` | Why there is no after picture, in a few words, when the fix cannot be seen (a timing, parsing or keyboard fix). Use it instead of `preview`. |

2. **Write each preview** as the fix the finding proposes, and nothing more.
3. **Shoot and build the page:** `node <this skill's folder>/scripts/visual-report.mjs <findings.json> --out <folder>`. Set `PLAYWRIGHT_CHROMIUM` to a Chromium binary when Playwright's own browser is not installed. It writes `<id>-before.png`, `<id>-after.png` and `report.html`, one self-contained page with the pictures inlined. It waits at most 3 s for the network to go quiet, so a page that keeps a stream open still gets shot, and where a picture fails, the page says why in its place.
4. **Look at every pair** before you hand the page over. If a crop misses the problem, or the after picture does not show the fix, change `selector`, `pad` or the preview and run it again. If the before picture shows the problem is not there, drop the finding.
5. **Hand over the page.** Give the person `report.html` (publish it or attach it where your environment can, so they can open it). They tick the findings they want (none start ticked) and press "Copy my choice", which copies a line like "Apply Laws of UX findings 1, 3, 4" to paste back to you. The line also stands in a field beside the button, to copy by hand where the page opens in a frame that blocks the clipboard.
6. **Apply only what they chose**, then shoot those findings again against the changed code, with no preview, to show the real result.
