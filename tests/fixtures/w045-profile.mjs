// W045, customer profile: a self-contained loopback review page. Run: node tests/fixtures/w045-profile.mjs
// The `base`, `header` and `account` blocks are byte copies shared with the other pages. Nothing can be changed or sent.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const style = String.raw`
/* shared:base start */
/* Readex Pro comes from the repository's pinned package. Without it the page falls back to system fonts.
   93.5% brings its Arabic to the line lengths of the original, and 92.5% its Latin letters and digits to the line breaks of the English page.
   Both faces reach the same height above and below the line, which puts the text on the original's height. */
@font-face {
  font-family: "Souqak Readex";
  font-weight: 160 700;
  size-adjust: 92.5%;
  ascent-override: 85.4%;
  descent-override: 34.6%;
  src: url("../../node_modules/@fontsource-variable/readex-pro/files/readex-pro-latin-wght-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Souqak Readex";
  font-weight: 160 700;
  size-adjust: 93.5%;
  ascent-override: 84.5%;
  descent-override: 34.2%;
  src: url("../../node_modules/@fontsource-variable/readex-pro/files/readex-pro-arabic-wght-normal.woff2") format("woff2");
  unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200E, U+FB50-FDFF, U+FE70-FEFF;
}
/* Browsers cut text in a field to the font's own height, which would take the hamza and the dots under letters.
   The same files with more room above and below: nothing is cut and the text stays on the same line. */
@font-face {
  font-family: "Souqak Readex Field";
  font-weight: 160 700;
  size-adjust: 92.5%;
  ascent-override: 137.3%;
  descent-override: 86.5%;
  src: url("../../node_modules/@fontsource-variable/readex-pro/files/readex-pro-latin-wght-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Souqak Readex Field";
  font-weight: 160 700;
  size-adjust: 93.5%;
  ascent-override: 135.8%;
  descent-override: 85.6%;
  src: url("../../node_modules/@fontsource-variable/readex-pro/files/readex-pro-arabic-wght-normal.woff2") format("woff2");
  unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200E, U+FB50-FDFF, U+FE70-FEFF;
}
:root {
  font-family: "Souqak Readex", Tahoma, Arial, sans-serif;
  color: #1f242e;
  background: #fff;
  --ink: #0c0a20;
  --purple: #7444a4;
  --grey: #686e7d;
  --line: #e9ebf0;
  --line-strong: #d1d5de;
  --surface: #f1f3f7;
  --placeholder: #d1d5de;
  /* Button colours. The original's colour is noted beside each one. */
  --button-icon: #686e7d;       /* original #686e7d: cart, bell */
  --button-surface: #f6f8fa;    /* original #f6f8fa: category menu */
  --button-text: #4e5663;       /* original #4e5663: category menu */
  --button-glass: #ffffff33;    /* original #ffffff33: banner button */
  --button-glass-text: #fff;    /* original #ffffff */
  --button-link: #7444a4;       /* original #7444a4: view all */
  --button-danger: #e22014;     /* original #e92215: sign out, darkened for contrast */
  --badge: #d62a4a;             /* original #ef4261: header counts, darkened for contrast */
}
* { box-sizing: border-box; }
body { position: relative; margin: 0; }
[hidden] { display: none !important; }
button, input, a { font: inherit; }
input { font-family: "Souqak Readex Field", Tahoma, Arial, sans-serif; }
h1, h2, p, ul { margin: 0; }
ul { padding: 0; list-style: none; }
a { color: inherit; text-decoration: none; }
button { padding: 0; border: 0; background: none; color: inherit; }
svg { display: block; flex: none; }
:focus-visible { outline: 2px solid var(--purple); outline-offset: 3px; }
/* The design's own height; the preview note comes after it. */
.frame { position: relative; min-height: 1024px; overflow-x: clip; }
.stage { position: relative; }
.preview-note { padding: 12px 40px; font-size: 12px; line-height: 18px; color: var(--grey); }
@media (max-width: 760px) {
  .frame { min-height: 100vh; }
  .preview-note { padding-inline: 16px; }
}
/* shared:base end */

/* shared:header start */
.top-bar, .main-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline: 40px;
  background: #fff;
  box-shadow: inset 0 -1px var(--line);
}
.top-bar { min-height: 60px; gap: 16px; font-size: 14px; line-height: 20px; }
.top-links { display: flex; flex-wrap: wrap; column-gap: 20px; color: var(--grey); }
.language {
  display: flex;
  direction: ltr;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  color: #1b1b1b;
  font-weight: 500;
}
.language svg:last-child { color: #292d32; }
/* Says which header controls are unavailable, in the empty middle of the bar. */
.header-note { min-width: 0; color: var(--grey); font-size: 12px; line-height: 18px; text-align: center; }
.main-bar { height: 100px; gap: 16px; }
/* A transparent border or outline is invisible here and becomes a real edge in high contrast. */
.logo { flex: none; width: 173px; height: 60px; outline: 1px solid transparent; background: var(--placeholder); }
.search {
  display: flex;
  flex: 0 1 840px;
  min-width: 0;
  height: 48px;
  border-radius: 12px;
  background: #fff;
  outline: 1px solid transparent;
  box-shadow: 0 0 0 1px var(--line);
}
.category {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 126px;
  border: 1px solid transparent;
  border-start-start-radius: 12px;
  border-end-start-radius: 12px;
  background: var(--button-surface);
  color: var(--button-text);
  font-size: 14px;
  line-height: 20px;
}
.category svg { color: #434950; }
.search-field {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-inline: 12px;
  border-radius: 12px;
}
.search-field svg { color: #686d73; }
.search-field input {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0;
  border: 0;
  outline: 0;
  background: none;
  font-size: 16px;
  color: var(--ink);
}
.search-field input::placeholder { color: #6f7585; opacity: 1; } /* original #9fa5b2, 2.47 to 1: too light to read */
.search-field:focus-within, body[data-active="search"] .search-field, body[data-active="typing"] .search-field {
  outline: 2px solid transparent;
  outline-offset: -2px;
  box-shadow: inset 0 0 0 1px #4e5663;
}
.search-caret {
  position: absolute;
  inset-inline-start: 46.6px;
  inset-block-start: 14.4px;
  display: none;
  width: 2px;
  height: 18px;
  background: #9fa5b2;
}
body[data-active="typing"] .search-caret { display: block; }
body[data-active="typing"] .search-field input::placeholder { color: transparent; opacity: 0; }
.actions { display: flex; flex: none; gap: 12px; margin-inline-start: auto; }
.action {
  position: relative;
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  color: var(--button-icon);
}
body[data-active="profile"] #profile-button, body[data-active="bell"] #bell-button { background: var(--line); }
.badge {
  position: absolute;
  top: 3px;
  left: 23px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid transparent;
  border-radius: 50%;
  background: var(--badge);
  color: #fff;
  font-size: 14px;
  font-weight: 200;
  line-height: 17px;
  transform: translateZ(0); /* grey smoothing: coloured edges made the digit look bold */
}
.profile-picture { width: 28px; height: 28px; border: 1px solid transparent; border-radius: 50%; background: var(--placeholder); }
.account { position: relative; }
@media (min-width: 1101px) {
  .actions { margin-inline-start: 0; }
}
@media (max-width: 1100px) {
  .top-bar, .main-bar { padding-inline: 16px; }
  .main-bar { flex-wrap: wrap; align-content: center; height: auto; min-height: 100px; padding-block: 12px; row-gap: 12px; }
  .search { flex-basis: 100%; }
}
@media (max-width: 760px) {
  .top-bar { flex-wrap: wrap; row-gap: 0; }
  /* Each link can be touched on 44px, padding included; the words stay where they were. */
  .top-links { flex: 1 1 0; column-gap: 0; margin-inline: -10px; }
  .top-links span { display: flex; align-items: center; min-width: 44px; min-height: 44px; padding-inline: 10px; }
  .header-note { order: 1; flex-basis: 100%; padding-block-end: 8px; text-align: start; }
}
@media (max-width: 480px) {
  .top-bar { align-items: flex-start; padding-block: 8px; }
  .main-bar { column-gap: 8px; }
  .logo { width: 104px; height: 36px; }
  .actions { gap: 8px; }
  .category { width: auto; padding-inline: 12px; white-space: nowrap; }
  .search-field input { text-overflow: ellipsis; }
  .search-field input::placeholder { font-size: 12px; }
  /* The field is read only, so the hidden clear button must not take room from the hint. */
  .search-field input::-webkit-search-cancel-button { display: none; }
}
@media (forced-colors: active) {
  .top-bar, .main-bar { border-block-end: 1px solid; }
}
/* shared:header end */

/* shared:account start */
.acc-page { padding: 48px; }
.acc-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 20px;
  margin-block-end: 32px;
  color: #555463;
  font-size: 14px;
  line-height: 20px;
}
.acc-crumbs svg { color: #161616; }
[dir="ltr"] .acc-crumbs svg { transform: scaleX(-1); }
.acc-crumbs [aria-current] { color: var(--purple); }
.acc-layout { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 24px; }
/* The side column is as tall as the page's content, so sign out ends level with it. */
.acc-side { display: flex; flex-direction: column; }
.acc-title { margin-block-end: 24px; color: var(--ink); font-size: 24px; font-weight: 600; line-height: 28px; }
/* Set to the original's 153px. */
[dir="rtl"] .acc-title { transform: scaleX(.94); transform-origin: right; }
.acc-list { display: grid; gap: 8px; margin-block-end: 8px; }
.acc-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding-inline: 11px;
  border: 1px solid #0000; /* edge in high contrast */
  border-radius: 12px;
  color: var(--grey);
  font-size: 14px;
  font-weight: 500;
  line-height: 16px;
}
.acc-item[aria-current] { background: var(--surface); color: #1f242e; }
.acc-count {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-inline-start: auto;
  border: 1px solid #0000;
  border-radius: 50%;
  background: var(--purple);
  box-shadow: 0 0 0 1px #fff;
  color: #fff;
  font-size: 11px;
  font-weight: 300;
  transform: translateZ(0);
}
.acc-logout { color: #d54033; line-height: 20px; }
/* The visible reason beside unavailable actions: the reason line of the sign-out box, without its dark box. */
.why { color: var(--grey); font-size: 12px; font-weight: 400; line-height: 18px; text-align: center; }
#acc-out-why { margin-block: auto 4px; }
.acc-main { min-width: 0; }
.acc-panel { border: 1px solid var(--line); border-radius: 16px; background: #fff; }
.acc-head {
  min-height: 105px;
  padding: 23px;
  border-block-end: 1px solid var(--line);
  border-radius: 15px 15px 0 0;
  background: #f9fafc;
}
.acc-head h1 { color: #1f242e; font-size: 20px; font-weight: 600; line-height: 30px; }
.acc-head p { margin-block-start: 8px; color: var(--grey); font-size: 14px; line-height: 20px; }
@media (max-width: 1100px) {
  .acc-page { padding: 32px 16px; }
}
@media (max-width: 900px) {
  .acc-layout { grid-template-columns: minmax(0, 1fr); }
  .acc-crumbs { margin-block-end: 24px; }
  #acc-out-why { margin-block-start: 4px; }
}
/* The current entry also differs by its thicker edge, not only by colour. */
@media (forced-colors: active) {
  .acc-item[aria-current] { padding-inline: 9px; border-width: 3px; }
  .acc-crumbs svg { color: CanvasText; }
}
/* shared:account end */

/* Button colours of this page, as the design has them. */
:root {
  --button-save: #7444a4;          /* save changes */
  --button-save-text: #fff;
  --button-quiet: #f9fafc;         /* reset all, reset password */
  --button-quiet-text: #7444a4;
  --button-photo: #fff;            /* change photo */
  --button-photo-text: #7444a4;
}
/* A transparent border or outline is invisible here and becomes a real edge in high contrast. */
/* The side menu ends 4px below this page's panel. */
.acc-main { padding-block-end: 4px; }
.pf-body { display: grid; grid-template-columns: minmax(0, 1fr) 399px; min-height: 735px; }
.pf-form { display: flex; flex-direction: column; min-width: 0; padding-block: 24px 23px; padding-inline: 23px 24px; }
.pf-side { display: flex; flex-direction: column; min-width: 0; border-inline-start: 1px solid var(--line); }
.pf-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; margin: 0 0 16px; padding: 0; border: 0; }
.pf-field label, .pf-field legend { padding: 0; color: var(--ink); font-size: 14px; line-height: 21px; }
.pf-field.tel label { line-height: 20px; }
.pf-field.country label, .pf-field.language-choice label { color: #1f242e; font-weight: 500; line-height: 16px; }
.pf-field.country { margin-block-start: 1px; }
/* A legend ignores the column's gap. */
.pf-field.birthday legend { margin-block-end: 6px; color: #1f242e; font-weight: 500; }
select { font-family: "Souqak Readex Field", Tahoma, Arial, sans-serif; }
.pf-field input, .pf-field select, .pf-phone {
  width: 100%;
  min-width: 0;
  height: 48px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 1px 2px #2c363506;
  color: var(--ink);
  font-size: 14px;
  line-height: 20px;
}
.pf-field input, .pf-field select { padding-inline: 11px; }
/* Fields that can be reached need an edge of 3 to 1 (this is 3.04 on white). The original's edge is paler. */
.pf-field input, .pf-phone { border-color: #929499; }
.pf-field input:focus-visible, .pf-field select:focus-visible { outline-offset: 1px; }
.pf-select { position: relative; display: block; }
.pf-select select { appearance: none; opacity: 1; padding-inline-end: 40px; }
.pf-select svg { position: absolute; top: 14px; inset-inline-end: 12px; color: #161616; pointer-events: none; }
@media (forced-colors: active) { .pf-select svg { color: CanvasText; } }
.pf-phone { display: flex; }
/* In high contrast the input's line lies exactly on the field's border and on the dial divider, so one edge shows. */
.pf-field .pf-phone input { flex: 1; height: 46px; border: 0; border-radius: 11px; border-start-start-radius: 0; border-end-start-radius: 0; outline: 1px solid #0000; outline-offset: 0; box-shadow: none; }
.pf-field .pf-phone input:focus-visible { outline: 2px solid var(--purple); outline-offset: -2px; }
/* A telephone field is left to right by default; the hint belongs beside the dial code. */
[dir="rtl"] .pf-phone input { direction: rtl; }
.pf-phone input::placeholder { color: var(--grey); opacity: 1; }
.dial { display: flex; flex: none; align-items: center; justify-content: center; gap: 8px; width: 83px; border-right: 1px solid #e4e3e5; font-size: 16px; }
[dir="rtl"] .dial { border-right: 0; border-left: 1px solid #e4e3e5; }
.flag { border-radius: 2px; }
.pf-date { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.pf-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; margin-block-start: auto; }
.pf-press { min-height: 48px; padding-inline: 23px; border: 1px solid #0000; border-radius: 12px; font-size: 16px; font-weight: 500; line-height: 20px; }
/* A hair tighter, so these two keep the original's widths in Readex Pro. */
.pf-press.save { padding-inline: 22px; }
.pf-press.save { min-width: 144px; background: var(--button-save); color: var(--button-save-text); }
.pf-press.reset { min-width: 159px; background: var(--button-quiet); color: var(--button-quiet-text); }
.pf-identity { min-height: 394px; padding: 24px 23px 23px 23px; border-block-end: 1px solid var(--line); background: linear-gradient(#7444a414, #7444a400) 0 0 / 100% 82px no-repeat, linear-gradient(#b6beff66, #9aa4f900) 0 0 / 100% 120px no-repeat; }
/* The note sits at the far end of the label's line without changing the label or the field. */
.pf-field.name { position: relative; }
.pf-field.name .why { position: absolute; top: 2px; inset-inline-end: 0; }
@media (max-width: 1200px) { .pf-field.name .why { position: static; text-align: start; } }
.pf-actions .why { flex: 1; align-self: center; min-width: 140px; }
.pf-tools { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: 160px; }
.pf-recovery .why { margin-block: auto 4px; }
.pf-photo { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
.ring { position: relative; flex: none; width: 112px; height: 112px; color: var(--purple); }
.avatar { position: absolute; top: 8px; left: 8px; width: 96px; height: 96px; border-radius: 50%; outline: 1px solid #0000; background: var(--placeholder); }
.pf-change { display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 142px; min-height: 40px; padding-inline: 18.5px; border: 1px solid #0000; border-radius: 12px; background: var(--button-photo); box-shadow: 0 1px 4px #0000001a; color: var(--button-photo-text); font-size: 14px; font-weight: 500; line-height: 16px; }
.pf-identity h2 { margin-block: 24px 16px; color: #1f242e; font-size: 24px; font-weight: 600; line-height: 28px; }
.pf-line { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--grey); font-size: 16px; line-height: 24px; }
.pf-line + .pf-line { margin-block-start: 8px; }
.pf-line bdi { min-width: 0; overflow-wrap: anywhere; }
.pf-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 24px 0 0; border: 1px solid var(--line); border-radius: 12px; }
.pf-stats > div { min-width: 0; min-height: 84px; padding: 15px; }
.pf-stats > div + div { border-inline-start: 1px solid var(--line); }
.pf-stats dt { color: var(--grey); font-size: 14px; line-height: 20px; }
.pf-stats dd { margin: 4px 0 0; color: #1f242e; font-size: 20px; font-weight: 600; line-height: 30px; }
.pf-recovery { display: flex; flex: 1; flex-direction: column; padding: 24px 23px 23px; }
.art { width: 112px; height: 112px; border-radius: 12px; outline: 1px solid #0000; background: var(--placeholder); }
.pf-recovery h2 { margin-block-start: 20px; color: #1f242e; font-size: 20px; font-weight: 600; line-height: 30px; }
.pf-recovery p:not(.why) { max-width: 271px; margin-block: 12px 2px; color: var(--grey); font-size: 16px; line-height: 24px; }
.pf-press.recover { width: 100%; background: var(--button-quiet); color: var(--button-quiet-text); line-height: 24px; }
@media (max-width: 1100px) {
  .pf-body { grid-template-columns: minmax(0, 1fr); }
  .pf-side { border-inline-start: 0; border-block-start: 1px solid var(--line); }
}
@media (max-width: 600px) {
  .acc-head { padding-inline: 15px; }
  .pf-form, .pf-identity, .pf-recovery { padding-inline: 15px; }
  .pf-date { grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1fr); gap: 8px; }
  .pf-field .pf-date input { padding-inline: 5px; }
  .pf-press { padding-inline: 12px; }
  .pf-actions > .pf-press { flex: 1; }
  .pf-change { min-height: 44px; }
  .pf-line { font-size: 14px; }
}
`;

const script = String.raw`
// shared:base start
'use strict';

const english = new URLSearchParams(location.search).get('lang') === 'en';
if (english) {
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
}

/* Swaps the Arabic copy for English. Line breaks in English copy are left to the browser. */
function translate(words, root = document) {
  if (!english) return;
  for (const element of root.querySelectorAll('[data-copy]')) {
    if (element.dataset.copy in words) element.textContent = words[element.dataset.copy];
  }
  for (const element of root.querySelectorAll('[data-label]')) {
    if (element.dataset.label in words) element.setAttribute('aria-label', words[element.dataset.label]);
  }
  for (const element of root.querySelectorAll('[data-placeholder]')) {
    if (element.dataset.placeholder in words) element.placeholder = words[element.dataset.placeholder];
  }
}

translate({ previewNote: 'Preview: unavailable buttons and links do nothing.' });
// shared:base end

// shared:header start
translate({
  topLinks: 'Store links', mall: 'Mall', membership: 'Membership', about: 'About us',
  contact: 'Contact us', codes: 'Discount codes', brand: 'Souqak', allCategories: 'All categories',
  searchLabel: 'Search', search: 'Search for a product or brand', cart: 'Cart, 0',
  bell: 'Notifications, 0', accountMenu: 'Account menu',
  headerNote: 'Store links, categories, search, cart and notifications are not available in this preview.',
});

if (english) {
  const language = document.querySelector('#language');
  language.href = '?lang=ar';
  language.lang = 'ar';
  language.setAttribute('aria-label', 'العربية');
  language.querySelector('#language-name').textContent = 'العربية';
  language.querySelector('.flag').setAttribute('hidden', '');
}

/* Narrow screens show the search under the buttons, so it also comes after them for the keyboard. */
const narrowHeader = matchMedia('(max-width: 1100px)');
function placeSearch() {
  const bar = document.querySelector('.main-bar');
  const box = bar.querySelector('.search');
  const focused = box.contains(document.activeElement) ? document.activeElement : null;
  if (narrowHeader.matches) bar.append(box);
  else bar.querySelector('.logo').after(box);
  if (focused) focused.focus({ preventScroll: true });
}
narrowHeader.addEventListener('change', placeSearch);
placeSearch();
// shared:header end

// shared:account start
translate({
  accCrumbs: 'Breadcrumb', accHome: 'Home', accTitle: 'Profile', accAccount: 'My account',
  accOrders: 'My orders', accPayment: 'Payment method', accAddress: 'My address',
  accSupport: 'Help and support', accLogout: 'Sign out',
  accWhy: 'Account links are not available in this preview.', accOutWhy: 'Signing out is not available in this preview.',
});

/* The page says which entry is its own with data-account on the body; data-orders replaces the badge's number. */
const accountEntry = document.querySelector('.acc-item[data-item="' + document.body.dataset.account + '"]');
if (accountEntry) {
  for (const name of ['role', 'aria-disabled', 'aria-describedby']) accountEntry.removeAttribute(name);
  accountEntry.setAttribute('aria-current', 'page');
}
if (document.body.dataset.orders) document.querySelector('.acc-count bdi').textContent = document.body.dataset.orders;

/* Search and the account menu belong to other screens, so these header controls do nothing here. */
for (const control of document.querySelectorAll('#profile-button, .search-field input')) {
  control.setAttribute('aria-disabled', 'true');
  control.setAttribute('aria-describedby', 'header-note');
}
document.querySelector('#header-note').textContent = english
  ? 'Store links, categories, search, cart, notifications and account are not available in this preview.'
  : 'روابط المتجر والفئات والبحث والسلة والإشعارات والحساب غير متاحة في المعاينة.';
// shared:account end

translate({
  account: 'My account', intro: 'Edit or complete your account information, including your security details.',
  fieldsWhy: 'Editing account details is not available in this preview.', saveWhy: 'Saving and resetting are not available in this preview.',
  photoWhy: 'Changing the photo is not available in this preview.', recoverWhy: 'Password reset is not available in this preview.',
  details: 'Account information', fullName: 'Full name', phoneLabel: 'Phone number', phoneHint: 'Enter your number',
  country: 'Country or region', countryValue: 'Indonesia', preferred: 'Preferred language', preferredValue: 'English',
  birthday: 'Date of birth', year: 'Year', month: 'Month', day: 'Day', reset: 'Reset all', save: 'Save changes',
  change: 'Change photo', customer: 'Souqak shopper', since: 'Since September 2020', bought: 'Products bought',
  boughtValue: '65 products', paid: 'Total payments', forgot: 'Forgot your password?',
  recovery: 'Do not worry, you can create a new password for your account.', recover: 'Reset password',
});

if (english) {
  document.title = 'Souqak | My account';
  for (const field of document.querySelectorAll('input[data-en]')) field.value = field.dataset.en;
}
document.querySelector('#language').href = english ? '?lang=ar' : '?lang=en';
`;

const page = String.raw`<!doctype html>
<!--
  Artwork placeholders (flat neutral boxes until the owner supplies the files):
  1. Header logo, 173x60.
  2. Header profile picture, 28x28 circle.
  3. Customer photo, 96px circle.
  4. Password illustration, 112x112.
-->
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>سوقك | حسابي</title>
<style>${style}</style>
</head>
<body data-account="account">
<div class="frame">
<!-- shared:header start -->
<header class="store-header">
  <div class="top-bar">
    <nav class="top-links" aria-label="روابط المتجر" data-label="topLinks">
      <span role="link" aria-disabled="true" aria-describedby="header-note" data-copy="mall">مول</span>
      <span role="link" aria-disabled="true" aria-describedby="header-note" data-copy="membership">عضويتنا</span>
      <span role="link" aria-disabled="true" aria-describedby="header-note" data-copy="about">من نحن</span>
      <span role="link" aria-disabled="true" aria-describedby="header-note" data-copy="contact">اتصل بنا</span>
      <span role="link" aria-disabled="true" aria-describedby="header-note" data-copy="codes">اكواد خصم</span>
    </nav>
    <p class="header-note" id="header-note" data-copy="headerNote">روابط المتجر والفئات والبحث والسلة والإشعارات غير متاحة في المعاينة.</p>
    <a class="language" id="language" href="?lang=en" lang="en" aria-label="EN English">
      <svg class="flag" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#0052b4"/><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#f0f0f0" stroke-width="2.6"/><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#d80027" stroke-width=".9"/><path d="M8 0v16M0 8h16" stroke="#f0f0f0" stroke-width="4.6"/><path d="M8 0v16M0 8h16" stroke="#d80027" stroke-width="2.6"/></svg>
      <span id="language-name">EN</span>
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
    </a>
  </div>
  <div class="main-bar">
    <div class="logo" role="img" aria-label="سوقك" data-label="brand"></div>
    <div class="search" role="search">
      <button type="button" class="category" aria-disabled="true" aria-describedby="header-note">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
        <span data-copy="allCategories">جميع الفئات</span>
      </button>
      <div class="search-field">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="11.5" cy="11.5" r="9"/><path d="m18 18 4 4"/></svg>
        <input type="search" readonly aria-label="البحث" data-label="searchLabel" aria-describedby="header-note" placeholder="ابحث عن منتج أو علامة تجارية هنا" data-placeholder="search">
        <span class="search-caret" aria-hidden="true"></span>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="action" aria-disabled="true" aria-describedby="header-note" aria-label="السلة، 0" data-label="cart">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M2.2 1.9h.9q1.8 0 2 2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M4.9 3.3h14.5q1.7 0 1.6 1.7l-.1 1.7h-16z"/><rect x="4" y="8.5" width="17" height="8.2" rx="2.3"/><circle cx="8.2" cy="20.5" r="1.75"/><circle cx="16.2" cy="20.5" r="1.75"/></svg>
        <span class="badge" aria-hidden="true">0</span>
      </button>
      <button type="button" class="action" id="bell-button" aria-disabled="true" aria-describedby="header-note" aria-label="الإشعارات، 0" data-label="bell">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M12 1.8a6 6 0 0 0-6 6v2.8q0 1-.5 1.9l-1.1 1.8c-.8 1.3-.2 2.7 1.2 3.1 4.2 1.4 8.6 1.4 12.8 0 1.4-.4 2-1.8 1.2-3.1l-1.1-1.8q-.5-.9-.5-1.9V7.8a6 6 0 0 0-6-6zM9.2 19.9h5.6q-.9 1.9-2.8 1.9t-2.8-1.9z"/></svg>
        <span class="badge" aria-hidden="true">0</span>
      </button>
      <div class="account">
        <button type="button" class="action" id="profile-button" aria-label="قائمة الحساب" data-label="accountMenu">
          <span class="profile-picture" aria-hidden="true"></span>
        </button>
      </div>
    </div>
  </div>
</header>
<!-- shared:header end -->
<div class="acc-page">
  <nav class="acc-crumbs" aria-label="مسار الصفحة" data-label="accCrumbs">
    <span data-copy="accHome">الرئيسية</span>
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4 6 8l4 4"/></svg>
    <span aria-current="page" data-copy="accTitle">الملف الشخصي</span>
  </nav>
  <div class="acc-layout">
<!-- shared:account start -->
<nav class="acc-side" aria-labelledby="acc-title">
  <h2 class="acc-title" id="acc-title" data-copy="accTitle">الملف الشخصي</h2>
  <ul class="acc-list">
    <li><span class="acc-item" data-item="account" role="link" aria-disabled="true" aria-describedby="acc-why"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="6" r="3.2"/><path d="M3.6 17v-.8c0-2.6 2.6-4.3 6.4-4.3s6.4 1.7 6.4 4.3v.8z"/></svg><span data-copy="accAccount">حسابي</span></span></li>
    <li><span class="acc-item" data-item="orders" role="link" aria-disabled="true" aria-describedby="acc-why"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9"/><circle cx="5.5" cy="16.1" r="1.6"/><circle cx="14.5" cy="16.1" r="1.6"/></svg><span data-copy="accOrders">طلباتي</span><span class="acc-count"><bdi>4</bdi></span></span></li>
    <li><span class="acc-item" data-item="payment" role="link" aria-disabled="true" aria-describedby="acc-why"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="2.5"/><path d="M2.5 7.6h15M5.6 11.2h2.9"/></svg><span data-copy="accPayment">طريقة الدفع</span></span></li>
    <li><span class="acc-item" data-item="address" role="link" aria-disabled="true" aria-describedby="acc-why"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM12 10v4.6M6 13.4c-2.2.9-3.5 2.2-3.5 3.6 0 2.3 4.2 4.1 9.5 4.1s9.5-1.8 9.5-4.1c0-1.4-1.3-2.700-3.500-3.600M8.600 17c1.800 1.300 5 1.300 6.800 0"/></svg><span data-copy="accAddress">عنواني</span></span></li>
    <li><span class="acc-item" data-item="support" role="link" aria-disabled="true" aria-describedby="acc-why"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 9.4a8.2 8.2 0 0 1 16.4 0M17.9 12.6a7.8 7.8 0 0 1-7.4 5.4M2 8.4h1q2 0 2 2.4t-2 2.4H2.4q-.9 0-.9-1.8zm16 0h-1q-2 0-2 2.4t2 2.4h.6q.9 0 .9-1.8z"/><path d="M7.6 10.8h.01M10 10.8h.01M12.4 10.8h.01"/></svg><span data-copy="accSupport">المساعدة والدعم</span></span></li>
  </ul>
  <p class="why" id="acc-why" data-copy="accWhy">روابط الحساب غير متاحة في هذه المعاينة.</p>
  <p class="why" id="acc-out-why" data-copy="accOutWhy">تسجيل الخروج غير متاح في هذه المعاينة.</p>
  <span class="acc-item acc-logout" role="button" aria-disabled="true" aria-describedby="acc-out-why"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6.5V5a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 17 5v10a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 5 15v-1.5M2 10h10M9 7l3 3-3 3"/></svg><span data-copy="accLogout">تسجيل الخروج</span></span>
</nav>
<!-- shared:account end -->
<main class="acc-main">
  <div class="acc-panel">
    <div class="acc-head">
      <h1 data-copy="account">حسابي</h1>
      <p data-copy="intro">قم بتحرير أو إكمال معلومات حسابك، بما في ذلك أمان بياناتك.</p>
    </div>
    <div class="pf-body">
      <section class="pf-form" aria-label="معلومات الحساب" data-label="details">
        <div class="pf-field name">
          <label for="name" data-copy="fullName">الاسم الكامل</label>
          <p class="why" id="why-fields" data-copy="fieldsWhy">تعديل معلومات الحساب غير متاح في هذه المعاينة.</p>
          <input id="name" value="متسوق سوقك" data-en="Souqak shopper" readonly aria-describedby="why-fields">
        </div>
        <div class="pf-field tel">
          <label for="tel" data-copy="phoneLabel">رقم الهاتف</label>
          <div class="pf-phone">
            <bdi class="dial" dir="ltr">+62 <svg class="flag" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path fill="#d8292f" d="M1 4h18v6H1z"/><path fill="#f4f5f8" d="M1 10h18v6H1z"/></svg></bdi>
            <input id="tel" type="tel" placeholder="أدخل رقمك" data-placeholder="phoneHint" readonly aria-describedby="why-fields">
          </div>
        </div>
          <div class="pf-field country">
            <label for="country" data-copy="country">الدولة/المنطقة</label>
            <span class="pf-select">
              <select id="country" disabled aria-describedby="why-fields"><option data-copy="countryValue">إندونيسيا</option></select>
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.500 7.500 5.500 5.500 5.500-5.500"/></svg>
            </span>
          </div>
          <div class="pf-field language-choice">
            <label for="language-choice" data-copy="preferred">اللغة المفضلة</label>
            <span class="pf-select">
              <select id="language-choice" disabled aria-describedby="why-fields"><option data-copy="preferredValue">الإنجليزية</option></select>
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.500 7.500 5.500 5.500 5.500-5.500"/></svg>
            </span>
          </div>
        <fieldset class="pf-field birthday">
          <legend data-copy="birthday">تاريخ الميلاد</legend>
          <div class="pf-date">
            <input value="2000" aria-label="السنة" data-label="year" readonly aria-describedby="why-fields">
            <input value="يناير" data-en="January" aria-label="الشهر" data-label="month" readonly aria-describedby="why-fields">
            <input value="1" aria-label="اليوم" data-label="day" readonly aria-describedby="why-fields">
          </div>
        </fieldset>
        <div class="pf-actions">
          <button type="button" aria-disabled="true" aria-describedby="why-save" class="pf-press reset" data-copy="reset">إعادة تعيين الكل</button>
          <p class="why" id="why-save" data-copy="saveWhy">الحفظ وإعادة التعيين غير متاحين في هذه المعاينة.</p>
          <button type="button" aria-disabled="true" aria-describedby="why-save" class="pf-press save" data-copy="save">حفظ التغييرات</button>
        </div>
      </section>
      <div class="pf-side">
        <section class="pf-identity" aria-labelledby="customer-name">
          <div class="pf-photo">
            <span class="ring" aria-hidden="true">
              <svg viewBox="0 0 112 112" width="112" height="112" fill="none"><circle cx="56" cy="56" r="55.500" stroke="currentColor" stroke-dasharray="5 5"/></svg>
              <span class="avatar"></span>
            </span>
            <div class="pf-tools">
              <button type="button" aria-disabled="true" aria-describedby="why-photo" class="pf-change"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.56" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.4 20.2v-5.4L15 3.200a1.600 1.600 0 0 1 2.200 0l3.600 3.400a1.600 1.600 0 0 1 0 2.200L9 20.200zM13.200 5.200l5.600 5.400M9.200 14.800l2.400-2.400"/></svg><span data-copy="change">تغيير الصورة</span></button>
              <p class="why" id="why-photo" data-copy="photoWhy">تغيير الصورة غير متاح في هذه المعاينة.</p>
            </div>
          </div>
          <h2 id="customer-name" data-copy="customer">متسوق سوقك</h2>
          <p class="pf-line"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.500" y="4" width="15" height="12" rx="2.500"/><path d="m5.500 8 3.500 2.500q1 .700 2 0L14.500 8"/></svg><bdi dir="ltr">shopper@example.com</bdi></p>
          <p class="pf-line"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.500" y="3.500" width="15" height="14" rx="2.500"/><path d="M6.500 2v3M13.500 2v3M2.500 7.500h15M6 11h.010M10 11h.010M14 11h.010M6 14h.010M10 14h.010"/></svg><span data-copy="since">منذ سبتمبر 2020</span></p>
          <dl class="pf-stats">
            <div><dt data-copy="bought">شراء المنتج</dt><dd data-copy="boughtValue">65 منتجاً</dd></div>
            <div><dt data-copy="paid">إجمالي المدفوعات</dt><dd><bdi dir="ltr">$5,230.00</bdi></dd></div>
          </dl>
        </section>
        <section class="pf-recovery" aria-labelledby="recovery-title">
          <div class="art" aria-hidden="true"></div>
          <h2 id="recovery-title" data-copy="forgot">نسيت كلمة المرور؟</h2>
          <p data-copy="recovery">لا تقلق، يمكنك إنشاء كلمة مرور جديدة لحسابك.</p>
          <p class="why" id="why-recover" data-copy="recoverWhy">إعادة تعيين كلمة المرور غير متاحة في هذه المعاينة.</p>
          <button type="button" aria-disabled="true" aria-describedby="why-recover" class="pf-press recover" data-copy="recover">إعادة تعيين كلمة المرور</button>
        </section>
      </div>
    </div>
  </div>
</main>
  </div>
</div>
</div>
<!-- shared:base start -->
<footer class="preview-note"><p id="preview-note" data-copy="previewNote">معاينة: الأزرار والروابط غير المتاحة لا تنفّذ شيئًا.</p></footer>
<!-- shared:base end -->
<script>${script}</script>
</body>
</html>`;

const digest = text => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const policy = `default-src 'none'; style-src ${digest(style)}; script-src ${digest(script)}; font-src 'self'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

// The only files served besides the page. A request path is looked up here and never turned into a file path.
const fonts = new Map(["latin", "arabic"].map(set => {
  const file = `node_modules/@fontsource-variable/readex-pro/files/readex-pro-${set}-wght-normal.woff2`;
  return [`/${file}`, new URL(`../../${file}`, import.meta.url)];
}));

const server = createServer({ requireHostHeader: false }, async (request, response) => {
  const host = `127.0.0.1:${server.address().port}`;
  const [path, query] = (request.url ?? "").split("?", 2);
  response.setHeader("Cache-Control", "private, no-store");
  if (request.headers.host !== host || request.method !== "GET" || (path !== "/" && !fonts.has(path))) {
    response.writeHead(404).end();
    return;
  }

  if (path !== "/") {
    try {
      const font = await readFile(fonts.get(path));
      response.writeHead(200, { "Content-Type": "font/woff2", "X-Content-Type-Options": "nosniff" }).end(font);
    } catch {
      response.writeHead(404).end();
    }
    return;
  }

  response.writeHead(200, {
    "Content-Security-Policy": policy,
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  }).end(page);
});

// Node answers these cases itself, without no-store, unless they are handled here.
const rejection = "HTTP/1.1 404 Not Found\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
const reject = (socket) => {
  socket.on("error", () => {});
  if (socket.writable) socket.end(rejection);
  else socket.destroy();
};
server.on("connect", (request, socket) => reject(socket));
server.on("clientError", (error, socket) => reject(socket));
server.on("checkExpectation", (request, response) => response.writeHead(404, { "Cache-Control": "no-store" }).end());

server.listen(0, "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
