# V015 block confirmation fixture

A standalone local preview of the customer block confirmation. All records are fictional. It is not mounted in the application and grants no permission or access.

## Open

Open `index.html` in a browser for Arabic (right to left). Add `?lang=en` to the address for English.

Block is disabled. Cancel and Escape close the dialog and return focus to the button that opened it. Nothing is loaded, stored or sent.

## Replay the checks

From the repository root, with Node 24 and Google Chrome installed:

```
npm ci
node fixtures/v015-block-confirmation/check.mjs
```

An optional folder argument, outside the repository, saves screenshots.

## Limitations

- The approved design is one Arabic desktop frame, 1440 by 1204. English, 1366 by 900 and 390 by 844 are adaptations awaiting review.
- The dialog follows the frame's sizes, spacing and colors. It is taller, because it adds the reason Block is unavailable.
- The licensed typeface and original artwork are replaced by system fonts and a generic glyph.
- The page behind the dialog is a small fictional customer list, not the screen shown behind it in the design.
- The design wires no behavior to Cancel, Block or the backdrop. Focus, Escape and backdrop behavior here are proposals.
- No side by side pixel comparison with a render of the original was made.
- Loading, empty, failed, no access and saved states do not apply to this fixture and were not built.
- Not tested: screen readers, other browsers, physical phones, zoom and forced colors.
