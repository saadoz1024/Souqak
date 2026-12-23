# Souqak clickable demo

One demo made of all 140 review screens. Sample data only: no requests, no accounts, nothing leaves the browser.

- `build.mjs` copies `public/review-gallery` to `public/demo-app`, keeps every link inside the demo and adds one script. The gallery is never edited. A screen fixed in the gallery is in the demo after the next build.
- Every frame has its own name in the browser tab, the guide and the start pages. It is the manifest's page label; the few corrections are the list `names` in `build.mjs`.
- `flow.js` finds which frame is open, follows the rules, keeps shared state in `sessionStorage` and draws the Demo guide.
- `early.js` is written into the head of every page by `build.mjs`. It keeps a second quick tap that comes before `flow.js` listens.
- `routes/<slice>.js` says what each control does. One owner per file.
- `walk.mjs` clicks every rule in a real browser.
- `art.js` and `art/*.json` put the design's pictures, which are kept outside Git, into the grey boxes. See [art/README.md](art/README.md).

`public/demo-app` is built, never committed; `npm run build` builds it before Next does. `/demo-app/index.html` (Arabic) and `/demo-app/en.html` open the home page, W001. The list of starts and screens is for whoever presents: `start-ar.html` and `start-en.html`, reached with the guide button.

There is one way in, in `routes/a-entry.js`: the home header's "Sign in" (W011) and "Create account" (W016, then the kinds on V002). A shopper goes on to W018 to W021, a merchant to V003 to V009. The design has no steps for a supplier, factory or investor, so their dashboard opens and says so. Each kind signs in to its own page: W001, V010, S001, F001 or I001. V001 and W017 are second drawings of the same steps and stay in the list of screens only.

## Build and test

```
node tools/demo/build.mjs <your folder>/demo-app
PW_ROOT=<folder with playwright> node tools/demo/walk.mjs <your folder> --area=Vendor --lang=ar,en --width=1440,390 --lanes=3
```

`check.mjs` checks the base itself (the guide button, language, frame-less links and more): `PW_ROOT=<folder with playwright> node tools/demo/check.mjs <your folder>`.

`--frame=W001,W002` tests only those frames: use it while you work. `--area` takes Website, Vendor, Supplier, Factory, Investor. `--inventory=file.json` also writes every visible control of every frame.

## Rules

```js
SouqakDemo.routes({
  rules: [
    { from: "W001", on: "#profile-button", to: "W002" },
    { from: "*Website", not: ["W008"], on: "button.action", text: [/^Cart/, /^السلة/], to: (el, demo) => (demo.read().basket?.length ? "W036" : "W008") },
    { from: "W022", on: ".add-basket", run: (el, demo) => demo.save({ basket: ["lamp"] }), to: "W028" },
    { from: "W013", on: "form button.primary", to: "W014", native: true },
  ],
  open: { W002: ["#profile-button"] },
  enter: { W036: (demo) => {} },
  behind: { W002: ["#account-panel", "W001"] },
});
```

| Key | Meaning |
|---|---|
| `from` | Frame, list of frames, `*Website` for an area, or `*`. `not` leaves frames out. |
| `on`, `text` | CSS selector, and the exact label or a pattern. Give both languages. Prefer a selector that works in both. |
| `to` | Frame, or `(element, demo) => frame`. |
| `run` | Runs first. Return `false` to stay. Without `to` the control only does its own thing. |
| `back` | Returns to the frame the person came from, else `to`. |
| `after`, `ok` | Lets the page's own click work first, then goes on when `ok(demo)` is true. |
| `native` | The page already does this itself. The rule only lets `walk.mjs` test it. |
| `see` | For `walk.mjs`: a selector that must become visible, for changes inside a page. |
| `setup` | For `walk.mjs`: selectors or functions to run first, such as opening a menu. |
| `widths` | For `walk.mjs`: `[min, max]` window width where the control exists. |
| `lang` | For `walk.mjs`: `"other"` when the control changes the language. |
| `when` | The rule only counts when `when(demo)` is true. |
| `open` | Clicks that show a frame's own state when it is opened directly. |
| `behind` | For a frame that is a window: the window's selector, and the frame that shows when the page closes it by itself, with Escape or a click beside it. Give a function when that frame needs its own set-up: `(demo) => demo.go("V056")`. |

If two files set `enter` or `open` for the same frame, both run, in file name order.

The first matching rule wins, in file name order and then line order. A control with a rule loses its "unavailable" state and its reason. A control without a rule stays honestly unavailable.
