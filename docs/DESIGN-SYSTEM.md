# Souqak design system

Read this before you draw, build or review any Souqak screen: the website, the four dashboards and the website builder's own controls. Use these values. Do not invent a colour, size or control.

**Where it comes from.** Measured on 23 December 2026 in the original design file, all 140 frames (51 website, 89 dashboard), and in the code of the demo screens and the real pages. Parts marked **Proposed** are not in the drawings and wait for Saad.

**What wins when things disagree.** Saad's newest recorded decision, then the approved frame of that screen, then this file, then older code. Report the difference.

**What this file does not cover.** The look of a vendor's own store. The vendor chooses that in the builder. These rules apply to Souqak's own screens, including the panels around the store being edited.

## 1. The look in five lines
1. White cards on a very light grey page, thin grey lines, almost no shadow.
2. One purple for the main action and for "you are here". Everything else is grey.
3. Arabic first, from the right. English is the same page mirrored.
4. Small, calm text: 14 for almost everything, 18 to 20 for titles.
5. Rounded, not bubbly: 12 on controls, 16 on cards, full circle on labels.

## 2. Colours
### Main
| Name | Value | Job |
|---|---|---|
| `purple` | `#7444a4` | Main button, current menu row, links, chosen state. White on it reads 6.8 to 1 |
| `purple-deep` | `#392265` | Icons in two tones, discount label on the website |
| `purple-tint` | `rgb(116 68 164 / 5%)` | Behind the current menu row and round icons |
| `ink` | `#1f242e` | Titles and normal text |
| `ink-strong` | `#0c0a20` | Website product text, short message box |
| `text-2` | `#4e5663` | Secondary text that must stay strong |
| `grey` | `#686e7d` | Helper text, menu rows, table heads. 5.1 to 1 on white |
| `line` | `#e9ebf0` | Lines and card edges |
| `line-soft` | `#f1f3f7` | Lines inside dashboard cards and tables |
| `line-strong` | `#d1d5de` | Edge of the square header buttons |
| `surface` | `#f1f3f7` | Second button, picture background |
| `surface-soft` | `#f6f8fa` | Category menu in the header |
| `page` | `#f9fafc` | Dashboard page, table head |
| `white` | `#ffffff` | Cards, header, side menu, website page |

### Status. Only for status, always with a word
| Meaning | Text | Fill | Edge | Drawn text colour, too pale to read |
|---|---|---|---|---|
| Good: active, paid, delivered | `#067647` | `#ecfdf3` | `#abefc6` | `#17b26a`, 2.6 to 1 |
| In progress, needs care | `#b54708` | `#fef6ee` | `#f9dbaf` | `#ef6820`, 2.9 to 1 |
| Bad: refused, out of stock | `#b92f55` | `#fdf8f9` | `#eab1bf` | `#ce4768`, 4.2 to 1 |
| Quiet: cancelled, not active | `#686e7d` | `#f9fafc` | `#e9ebf0` | none |
| Notice: closed, waiting | `#6b5310` | `#fefce8` | `#ecd9a0` | none |

### Made darker so people can read them
Saad allows darker small text (22 December 2026). Use the right column.

| Where | Drawn | Use |
|---|---|---|
| Hint inside a field | `#9fa5b2`, 2.5 to 1 | `#6d7382` |
| Red number on the bell and basket | `#ef4261`, 3.7 to 1 | `#d62a4a` |
| Sign out, red text | `#e92215`, 4.46 to 1 | `#e22014` |
| Error text, old price | `#d54033` | `#c93527` |
| Edge of a field, tick box or switch | `#e9ebf0`, 1.2 to 1 | `#8d93a2` |

Text needs 4.5 to 1. The edge of a control needs 3 to 1.

### Do not use in new work
- `#4a32e3`, a blue purple. It comes from a bought kit inside the drawings and appears on some tick boxes, links and sample buttons. Use `purple`. Keep it only on a screen already approved with it, such as the basket's round ticks. **Open for Saad:** change those too?
- `#674096`, Alexandria and Inter. They are in the old shop and old dashboard styles (`app/(shop)`, `app/(dash)`). Do not copy from those files.

## 3. Type
**Font:** Readex Pro, for Arabic and English. The drawings use 29LT Kaff, and no licence to use it in the app is on record. Saad ruled out Alexandria. Load the four faces from `app/(store)/base.css`; they carry size corrections that make lines break as drawn. Text inside a field uses "Souqak Readex Field", or the tops and dots of Arabic letters are cut.

| Use | Size / line | Weight |
|---|---|---|
| Website banner and large heading | 32 / 36 | 600 |
| Dialog or sign-in title | 28 / 32, or 24 / 28 | 600 |
| Section title, large figure, side menu title | 20 / 30 | 600 |
| Dashboard page title | 18 / 28 | 600 |
| Card title, product name | 18 / 24 | 500 |
| Main button, field text, website text | 16 / 24 | 500 button, 400 text |
| **Normal text, menu, table cell** | **14 / 20** | 400, or 500 to stress |
| Helper text, table head, label | 12 / 18 | 400 |
| Number in a small circle | 11 / 18 | 500 |

- Three weights only: 400, 500, 600. Nothing under 11. A sentence is never under 12.
- Readex is wider than the drawn font. If a title breaks, make it up to 2 smaller. Never squeeze the letters.
- No letter spacing and no slanted text in Arabic.

## 4. Space, corners, lines
**Steps:** 4, 8, 12, 16, 20, 24, 32, 40, 48, 80. Use 8 and 12 inside a control or row, 12 between dashboard cards, 16 inside a card, 24 between parts, 40 or 80 between website sections. 2 and 6 are only for fine alignment inside a control.

| Corner | Where |
|---|---|
| 4 | Tick box |
| 8 | Filter field, small square button |
| 12 | Button, field, menu row, small card |
| 16 | Card, table box, dialog, banner, picture |
| full | Label, page number, round icon, picture of a person |

**Shadow:** cards get a 1px line, not a shadow. A small one is allowed on website cards: `0 1px 2px #2c363506`. A menu that floats: `0 4px 6px -2px #0d0d1208, 0 12px 16px -4px #0d0d1214`.

## 5. Page layout
All frames are 1440 wide.

| Part | Website | Dashboards |
|---|---|---|
| Header | 160 high: a 60 row (links, language), then a 100 row (logo, search, buttons) | the same |
| Header side space | 40 | 40 |
| Page side space | 48 (content 1344) | side menu 270, then content with 24, and 40 at the far edge |
| Page colour | white | `page` |

- **Dashboard order:** page title with one line under it and one main button at the far side; figures, up to four in a row; filters; the table or list; page numbers.
- **Sign-in and registering:** one card 480 wide, padding 40 / 24 / 24, beside a picture wall, or in the middle with "Step x of y".
- **Sizes of screen:** full layout from 1100 up. Below 1100 the side menu is hidden and side space is 16. Below 760 there is one column and a table becomes cards. Check 1440, 390 and 360.
- The menu button for dashboards on a phone is **not drawn and not built in the shared frame**: there the side menu is only hidden. Do not ship a dashboard page for phones without another way to move around.

## 6. Arabic and English
1. Set `lang` and `dir` on `<html>`. Write styles with start and end (`margin-inline-start`, `inset-inline-end`, `text-align: start`), never left and right.
2. Arabic: side menu on the right, text starts at the right, the main button of a page title sits at the left.
3. **Mirrors:** back, next and sign-out arrows, step progress, side menu.
   **Does not mirror:** logo, pictures, ticks, media buttons, the number on the bell (top right corner in both), the switch (on is at the right in both, as drawn).
4. Wrap numbers, money, codes, phone numbers and e-mails in `<bdi>`. Phone and code fields are typed from the left. What a person types in a search keeps its own direction (`unicode-bidi: plaintext`).
5. Digits are 0 to 9 in both languages, as in nearly all drawings (4,055 texts, against 81 with ٠ to ٩).
6. Give text room: English can be longer or shorter than Arabic. No fixed width on a button with text. Long names wrap or end in "…" with the full name available.
7. Every sentence exists in both languages, written by itself and not word for word.
8. **Money:** the drawings mix riyals (37 screens) and dollars (45 screens). **Open for Saad.** Until then use what the approved screen shows, and one format within a page.

## 7. Controls
### Buttons
| Kind | Look | Size |
|---|---|---|
| Main, one per screen | `purple`, white, 16 / 500 | 48 high, corner 12, side space 24 |
| Second | `surface`, `ink` text | 48, corner 12 |
| Second with purple | `surface`, `purple` text and 1px purple edge | 48, corner 12 |
| Small | 14 / 500, same colours | 40, corner 12 |
| In a card ("View all") | `page`, purple text, 12 / 500 | 36, corner 12 |
| Row action, icon only | white, 1px edge, corner 8, with a spoken name | 28 on a computer, 44 to touch |
| Header button | white, 1px `line-strong`, icon 24 | 48 x 48, corner 12 |
| Delete, in a question | `#a9574f`, white | 48, corner 12 |

- **Cannot be used:** keeps its colour at half strength, and the reason stands beside it.
- **Hover, Proposed:** main `#623890`, second `#e9ebf0`, text link underlined. The drawings show no hover for Souqak's purple.
- **Busy:** the button keeps its width, says what is happening, and cannot be pressed twice.

### Fields
Label above, 14 / 500, 6 between label and box. Box 48 high, corner 12, side space 12, text 16. Filters above a table are 42 high, corner 8, text 14, and 46 on a phone. The error stands under the field in `#c93527`, says how to repair it, and nothing typed is lost.

### Drop-down
Looks like a field with an arrow at the end. Use the system list for a short list, and a list with search from about ten entries. Look at a 21st.dev example first ([UI skills](UI-SKILLS.md)).

### Tick, round choice, switch
Tick 18 (16 in a table), corner 4. Switch 38 x 20. Chosen is `purple`. The area to touch is 44.

### Label (status)
24 or 32 high, full corner, 12 / 400, side space 16, 1px edge, colours from section 2.

**"You are here" label** (next step, in use): text and 1px edge `purple`, fill `purple-tint`, 24 high. Approved by Saad with the vendor Home, 23 December 2026.

### Steps
Approved by Saad with the vendor Home, 23 December 2026. Line 8 high, `purple` on `surface`, full corner. Circle 32 in a list. Rows at least 72 high, `line-soft` between them.
**Locked step:** lock icon in a circle with a `line-strong` edge, quiet label "Locked", and one line saying what opens it. It is not a link.

### Table
White box, 1px `line-soft`, corner 16. Head row 44 high on `page`, 12 grey. Rows 56, or 64 with a picture or two lines, with a line under each. Side space 16. Text starts at the start, numbers too. Row actions at the end. Below 1000 of its own width it becomes cards with the name of each value.

### Page numbers
Circles of 36, the current one `#242730` with white. Previous and Next are pills with a word. 44 on a phone.

### Figure card
White, corner 16, padding 16. Round icon 48 on a tint, small grey name, number 20 / 600. No made-up percentages.

### Side menu
270 wide, rows 48 high, 8 apart, icon 20, corner 12. The current row has purple text, a filled icon and `purple-tint`. Sign out stands at the bottom in red.

### Question (dialog)
400 wide, corner 16, padding 24 or 32, centred. Behind it `#0c0a20` at 20% with a 4px blur. Title, one sentence, main answer, then the safe answer. Escape and the safe answer close it, and the keyboard goes back to where it was. Open it only through `components/store/question.ts`, which stops a double click from answering.

### Short message
Dark box `#0c0a20`, white, corner 12, at the bottom centre, with "Undo" where it can be undone.

### Icons
Line icons, 20 or 24, 1.25 to 1.5 thick, in the colour of the text. The drawings use the Hugeicons style. Take one that is already in `components/store/dashboard-icons.tsx`. Never an emoji.

## 8. Every screen has these states
Empty, loading, failed, no access, saved. An empty list is one sentence and one button. See [screen rules](SCREEN-APPROVAL.md#the-screen-rules).

## 9. For everybody
- Focus is always visible: `2px solid` purple, 3 away.
- 44 x 44 to touch below 1100, even when the picture is smaller.
- Movement, **Proposed**: 150 ms on colour, 200 ms on something that opens. None when the person asked for less movement.
- High contrast mode: shapes drawn only with a fill need a transparent outline.
- Colour never carries the meaning alone.

## 10. Where the parts are
The parts are on the branch `app/base` until they reach main. Check that they exist in your branch.

| Need | Use |
|---|---|
| Fonts, colours, website header styles | `app/(store)/base.css` |
| Website header | `components/store/header.tsx` |
| Dashboard frame and side menu | `components/store/dashboard.tsx` |
| Icons | `components/store/dashboard-icons.tsx` |
| Table, filters, labels, page numbers, switch | `components/store/products.tsx` and its styles |
| Basket, price summary, amount buttons | `components/store/basket-page.tsx` |
| Account menu | `components/store/account.tsx` |
| Opening a question safely | `components/store/question.ts` |

There is no shared button, field, label or dialog part yet: each page still has its own copy. When you need one a second time, take it out of the page into a shared part. Do not write a third copy.

## 11. Before you say a screen is ready
- [ ] Compared with its approved frame at 1440 in Arabic, side by side.
- [ ] No colour, size or corner that is missing here, or the reason is written down.
- [ ] One main button.
- [ ] Arabic and English, 1440 and 390, no sideways scroll, no cut letters.
- [ ] Keyboard only: everything reachable, focus visible.
- [ ] All five states seen.
- [ ] Real words and believable samples, no "Lorem" and no "Button".
