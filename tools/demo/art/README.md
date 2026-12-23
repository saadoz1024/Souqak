# The design's pictures in the demo

The repository is public. **No picture, crop, base64 picture, screenshot or design file may enter Git, a PR or a comment.**
Git holds only code and these text maps. The pictures sit in a folder outside the repository.

## Build

```
node tools/demo/build.mjs <out>/demo-app <art folder>     # or DEMO_ART=<art folder>
```

Without the art folder the demo builds as before and the boxes stay grey. With it, the pictures are copied to
`demo-app/_art`. Never upload that folder or a build that holds it without the owner's yes.

## Make the pictures (only on the computer that has the design)

```
PW_ROOT=<folder with playwright> node tools/demo/art-make.mjs <render dir> <art folder>
```

`<render dir>` is written by the private renderer, outside Git. On the build PC: render data in
`<private>/src/render`, pictures in `<private>/art`, tools in `<private>/tools`:

- `node boxes.cjs W001` lists a frame's picture boxes: key, place and size as the design draws them.
- `../src/sheet*.jpg` shows every picture with its key.
- `node probe.mjs <built> ar 1440 W001` lists the grey boxes of a built page.

## Maps

One file per area or worker. `frames` names a frame, `*Website` (an area) or `*`. A frame's own entry wins over a shared one.

```json
{ "on": ".shot > .ph.airpods", "art": "p008", "fit": "contain", "at": "center", "alt": { "ar": "سماعات", "en": "Earbuds" } }
```

Next to `frames`, `"like": { "W002": "W001" }` gives a frame another frame's entries after its own.

| Key | Meaning |
|---|---|
| `on` | CSS selector of the box. Prefer ids and stable classes. |
| `art` | A key, or a list given to the matching boxes in page order. `null` gives the box the sign. |
| `near`, `words` | Only with `"art": "product"`: the picture then follows the product's name, from the list `products` in `shared.json`. The name is the text beside the box, or the text of `words` inside the closest `near`. A name that is not in the list gets the sign. |
| `fit` | `contain` (default), `cover`, or any `background-size`. |
| `at` | `background-position`. `start` and `end` follow the reading direction. |
| `alt` | Short name in both languages for product, store and logo pictures. Leave it out for decoration. |
| `color` | Colour behind the picture when the design has one. Default: clear. |
| `keep` | The box holds text or controls: keep them and put the picture behind. |
| `hide` | With `keep`: the drawn stand-ins inside the box to hide. |

Art keys: `p012` is the widest view of picture 12, `p012@W001` its crop in one frame, `p012@W001#1` the second one
there. A name under `vectors` is a drawing (logo, icon) cut from a frame: `{ "frame": "W001", "rect": [x, y, w, h] }`.

An item of `products` may have `with`: the name must then also hold one of those words (clothes: only the navy ones, the
only colour the design has a picture of). `main[data-picture="none"]` or `"watch"`, set by a route file, settles the picture of a
page about one product.

A product's box without a picture shows the parcel sign (`sign.svg`, `[data-art-empty]` in `art.css`), the same one on every
screen, so that it does not look like a picture that failed to load.

## Rules

- Take the picture the design data puts in that box, even when the page's text says something else. List it.
- Never use a picture that shows a real private person's data: documents, ID cards, phone numbers, bank details.
  List it and leave the box. `p011` is left out.

## Check

```
node tools/demo/art-check.mjs <built with art> <built without art> --frame=W001 --lang=ar,en --width=1440,390 --open
```

It fails when a mapped box has no picture, changed size or place, or the page raised an error. `--open` lists the
grey boxes that are left. `npm test` fails when a picture file is tracked under `tools/demo` or `public`.
