# Demo plan

Goal, from the owner: one working demo that contains all the screens. A person starts at the home page or at one of the six starting points and clicks through the whole product. **Done** means: all 140 frames are reached by clicking from W001, in Arabic and English, on desktop (1440) and phone (390), every rule passes `walk.mjs`, and the main journeys below work without the Demo guide.

"Working" means that it behaves as a product with sample data. It is not a real account, payment or message.

## Slices

| Slice | File in `routes/` | Frames |
|---|---|---|
| A shop | `website-1-shop.js` | W001-W010, W022-W035, and the website header on every Website frame |
| B account | `website-2-account.js` | W011-W021, W036-W051 |
| C vendor daily work | `vendor-1-daily.js` | V001-V021, V030-V034, V036, V053, and the header and side menu on every Vendor frame |
| D vendor products and settings | `vendor-2-products-settings.js` | V022-V029, V035, V037-V052, V054-V062 |
| E business | `business.js` | all S, F and I frames, with their headers and side menus |
| F release | `build.mjs`, `walk.mjs`, `flow.js`, start pages, package and server files, tests | none |

Only change your own route file. Never change `public/review-gallery`. If `flow.js` cannot do what you need, use `run`, `enter` or `open` first. A real fault in the base goes in your report with the exact fix; do not edit it.

## Journeys

1. **Shopper:** W001 home, header menus (W002 account, W003 categories, W008 or W036 basket, W009 notifications, W010 language), search (W005 empty, W007 history, W006 suggestions, W031 results, W032 none), product (W022, tabs W023 to W026, picture W027, saved W029, share W030), add to basket (W028), store (W033, W034, W035), basket (W036, remove W038, empty W037), checkout (W039, W040, W041, W042, W043, W044), orders (W046, W047, W048).
2. **Access:** The home header's "Sign in" to W011. Wrong password W012, recovery W013, W014, W015, back to W011. Sign in asks which kind of account it is, unless it was made in this tab, and opens W001, V010, S001, F001 or I001. "Create account" W016, V002 with five kinds; a shopper goes on to W018 to W021, then W001.
3. **Account:** W045 with W046, W049, W050, W051, and sign out through W004.
4. **New vendor:** "Add your store now" on W001 opens W016. V002 to V009, then V017.
5. **Workspace chooser V017:** its cards open the store dashboard V010, and, where the card text allows it, supplier S001, factory F001 and investor I001.
6. **Vendor:** V010 and its side menu to every section, V053 from the overview's "View all", list to drawer to dialog and back.
7. **Supplier, factory, investor:** the same, from S001, F001 and I001. S018 "send" is allowed to end in a clear demo message.
8. **Moving between areas:** The own picture opens V017 for a vendor; a supplier, factory or investor gets a short list, because their account page is not designed yet. The logo opens W001. Log out opens W004's page or W011.

## Shared state, `demo.save({...})`

| Key | Value |
|---|---|
| `signedIn` | true after a sign-in, a finished registration or on any dashboard; false after sign out |
| `kind`, `accounts`, `joining`, `undrawn` | whose dashboard it is; the kinds of the accounts made in this tab, by address; the address of the one being made; the kind whose missing steps are still to be said (`a-entry.js`) |
| `basket` | list of `{ id, qty }`. Slice A adds, slice B changes and empties. |
| `address`, `promo`, `paid` | set in checkout |
| `store` | true after V009 |

## Rules of the work

- A control goes where its words say. No surprise jumps. If no frame fits, leave the control unavailable with its reason, and list it.
- "Continue", "Next" and "Save" respect the page's own checks: use `after` with `ok`, or `native`, when the page validates. Do not skip a visible error.
- Closing a drawer or dialog returns to the list page behind it. Browser Back must keep working.
- Main controls that need no new frame should do something real where it is cheap with `run`: quantity, save, basket count. Text you write into a page is plain, in both languages, and uses `textContent`.
- Both languages and both widths. On phones the menu may need `setup`.
- Do not show a success that the person did not cause. No real names, phone numbers, e-mails or addresses.
- Frames that share one address (W039 and W040, W041 and W042) or need a click to appear use `open` and a rule with `see`.
- 26 gallery frames are being completed by other officers at the same time (V053, S006, V015, W023, W026, W028, W035 and others). Prefer ids, roles and words over positions, so that your rules survive a fixed page.
