# Product Basics: retained comparison fixture

A standalone, offline copy of the retained Add New Product / Basic Information
appearance. It is for comparison only. It is not a redesign, not mounted in the
app and not approved by the owner.

## Open it

Open `index.html` from disk for Arabic (RTL), or add `?lang=en` for English
(LTR). It needs only `index.html`, `fixture.css` and `fixture.js`.

The five sample fields can be edited. Nothing is stored or sent, and a reload
empties them. The steps are not links. Save, Next, Add specification and Add to
cart are disabled. There is no separate publish control.

## Retained as is

- The "Full title" label sits on a field that asks for a description.
- The archive records a Next transition; Next stays unavailable here.
- The product picture is a generic CSS drawing.

## Evidence limits

- The archive size checked is 1440 × 1176, plus 1366 × 900 and 390 × 844.
- Native frame rendering, native fonts, original English and phone appearances
  and a live prototype are not verified. The original Figma source was not used.
- No font files ship here. Installed Alexandria or Inter are used if present,
  otherwise system fonts, so text shapes differ from the bundled-font comparison.
- The card and button styles are written locally, not shared with any app.

## Check it

Requires Node 24 or newer and installed Google Chrome. Run from this folder:

```sh
FIXTURE="$PWD"
QA="$(mktemp -d)"
cp verify.spec.mjs "$QA" && cd "$QA" && npm init -y
npm i prettier@3.10.2 @playwright/test@1.66.0 @axe-core/playwright@4.14.1
npx prettier --check "$FIXTURE"
FIXTURE_DIR="$FIXTURE" npx playwright test verify.spec.mjs --workers=1
```

The repository build, type check and tests do not apply: nothing here is
imported by the app.
