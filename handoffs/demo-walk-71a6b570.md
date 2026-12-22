# Demo walk on the Mac

Chrome 159, built without the design's pictures. Every red rule was clicked once more alone. Only what failed twice is listed.

## Commit 71a6b570: walk.mjs, all 140 frames

| Combination | Clicks | Pass | Fail |
|---|---|---|---|
| English 1440 | 2284 | 2283 | 1 |
| Arabic 1440 | 2284 | 2283 | 1 |
| English 390 | 2249 | 2248 | 1 |
| Arabic 390 | 2249 | 2248 | 1 |

Real failures:

1. **S013, Arabic, 1440 and 390.** Rule `.w-main` (business.js), button "تأكيد سحب الرصيد" (Confirm withdrawal). Nothing visible happens: the demo message is written, but its box has no height in Arabic. In English the message shows. Same on 0d481782.
2. **V037, English, 1440 and 390** (known). Rule `button.help` (vendor-2-products-settings.js). The help shows a note for reviewers: "Enter made-up details. Do not use real keys."

The rules alone do not reach F001, F002, F003 and W044 from W001. By real clicks they open: V002 with "factory" leads to F001 (from there F002 and F003), and W041 leads through W043 to W044, in all four combinations (clicked on 0d481782).

Ready time: 560 openings (140 frames, four combinations), slowest 0.54 seconds. No page needs more than 3 seconds; V049 needs 0.45.

## Commit 71a6b570: check.mjs

26 passed, 2 failed, both again when repeated alone:

1. **W031, Arabic, 1440.** The Demo guide button covers two brand choices in the filter, "hp" and "samsung". Small fault.
2. **"A page that changes its own language" on F001.** The check itself is out of date: it looks for a button, and the control is now a link. Clicked by hand on 0d481782, Arabic to English and back works.

## Commit 0d481782: V049

Ten fresh openings in each combination, with stand-in pictures under the real names, because the real ones are not on this Mac. This proves which picture is placed, not how it looks.

| V049 | English 1440 | Arabic 1440 | English 390 | Arabic 390 |
|---|---|---|---|---|
| Normal speed, right | 10 of 10 | 10 of 10 | 10 of 10 | 10 of 10 |
| Visa picture slowed by 1.5 seconds, right | 10 of 10 | 10 of 10 | 10 of 10 | 10 of 10 |
| Same slow test on 71a6b570, right | 0 of 3 | 0 of 3 | 0 of 3 | 0 of 3 |

The fix works for opening the page. Not tested here: deleting or adding a card.

## Commit 0d481782: the 10-minute path

Steps 0 to 25 of Functional Testing's list, checked as 37 parts. Built without pictures, real mouse clicks, a fresh tab for each section.

| | English 1440 | Arabic 1440 | English 390 | Arabic 390 |
|---|---|---|---|---|
| Parts right | 37 of 37 | 37 of 37 | 37 of 37 | 37 of 37 |
| Page errors | 0 | 0 | 0 | 0 |

- Shopper: search, product, basket, delivery, payment, receipt.
- Vendor: order confirmed, product added and published.
- Supplier: quote sent and found in the list.
- Factory: an order opened.
- Investor: comparison opened.

Earlier tries stopped where the test script expected other words or controls. The script was corrected, and this is the full run after that. Not tested: a real phone, other browsers, how the real pictures look.
