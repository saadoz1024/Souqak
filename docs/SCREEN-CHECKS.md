# Screen checks

## 1. By hand, for every changed screen
Check at **390 × 844** (phone) and **1366 × 900** (computer), in every language the project supports.

- [ ] Fill every field, use every picker, save, reopen and compare.
- [ ] See all five states: empty, loading, failed, no access, saved.
- [ ] A refused save keeps what was typed.
- [ ] A person without the permission can't see or use it, even with the direct link.
- [ ] Back returns to the same place.
- [ ] It works with the keyboard, and you can see where you are.
- [ ] Buttons are at least 44 px on a phone.
- [ ] Nothing is cut off, overlapping or scrolling sideways.
- [ ] Very long names, zero items and many items still look right.
- [ ] No errors in the browser console.
- [ ] The rules in `SCREEN-APPROVAL.md` pass.

Keep a phone and a computer screenshot of the result.

## 2. Automatic checks worth having
Add them in this order as the project grows.

| Check | What it catches |
|---|---|
| Type check and unit tests | Broken code |
| Page opens without errors | Blank or crashed pages |
| Main journey in a real browser (for example with Playwright) | A broken save, search or sign-in |
| Code scan for forbidden things | Browser alert boxes, unlabelled fields, colours outside the list |
| Accessibility scan (for example axe) | Low contrast, missing labels |
| Size check at phone width | Sideways scrolling, small buttons |

## 3. Which ones run
- **On each change:** only the screens that changed, plus one screen for a shared piece.
- **When the page frame or menu changes:** one screen from every area.
- **Every night:** all of them. A failure opens an issue.

## 4. Rules
- Never weaken or skip a check to pass. Fix the screen.
- If the design really changed, update the check in the same change and say so.
- A check that fails only sometimes is a bug to fix, not to ignore.
- A skipped check is reported as "not run", never as "passed".
- Use test accounts with made-up data, never someone's own login.
