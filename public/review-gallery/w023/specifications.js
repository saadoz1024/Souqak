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
  headerNote: 'Store links, categories, search, cart, notifications and the account menu are not available in this preview.',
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

// shared:product start
function local(arabic, englishText) {
  return english ? englishText : arabic;
}

if (english) {
  for (const node of document.querySelectorAll("[data-en]")) node.textContent = node.dataset.en;
  for (const node of document.querySelectorAll("main [data-en-label]")) node.setAttribute("aria-label", node.dataset.enLabel);
  for (const node of document.querySelectorAll("[data-en-placeholder]")) node.placeholder = node.dataset.enPlaceholder;
}
// shared:product end

const profile = document.querySelector('#profile-button');
profile.setAttribute('aria-disabled', 'true');
profile.setAttribute('aria-describedby', 'header-note');

document.title = local("المواصفات", "Specifications");

// Text, digits and repeats follow the original picture.
const groups = [
  {
    title: ["المنتجات", "Products"],
    facts: [
      [
        ["اسم المنتج", "Product name"],
        [
          'ماك بوك إير 13" من أبل بشريحة M4، معالج 10 نواة / معالج رسومي 8 نواة، ذاكرة 16 جيجابايت، SSD بسعة 256 جيجابايت',
          '13" MacBook Air from Apple with M4 chip, 10-core CPU / 8-core GPU, 16GB memory, 256GB SSD',
        ],
      ],
      [["العلامة التجارية", "Brand"], ["Apple", "Apple"]],
    ],
  },
  {
    title: ["خصائص المنتجات", "Product properties"],
    facts: [
      [["السلسلة", "Series"], ['ماك بوك إير 13" من أبل', '13" MacBook Air from Apple']],
      [["سنة الإصدار", "Release year"], ["2025", "2025"]],
      [["اللون", "Color"], ["Silver", "Silver"]],
      [["لون الشركة المصنعة", "Manufacturer color"], ["Silver", "Silver"]],
      [["لوحة الأرقام", "Numeric keypad"], false],
      [["حجم الشاشة", "Screen size"], ['\u200e13.6 "', '13.6 "']],
      [["نظام التشغيل", "Operating system"], ["macOS", "macOS"]],
    ],
  },
  {
    title: ["التخزين", "Storage"],
    facts: [
      [["قارئ بطاقات الذاكرة", "Memory card reader"], false],
      [["نوع القرص الصلب", "Drive type"], ["SSD", "SSD"]],
      [["حجم SSD", "SSD capacity"], ["256 جيجابايت/512 جيجابايت", "256GB/512GB"]],
      [["محرك الأقراص البصرية", "Optical drive"], ["لا شيء", "None"]],
    ],
  },
  {
    title: ["الميزات", "Features"],
    tall: true,
    facts: [
      [["TPM \u00a02.0", "TPM 2.0"], false],
      [["لوحة مفاتيح مضاءة", "Backlit keyboard"], true],
      [["التعرف على الوجه", "Facial recognition"], false],
      [["قارئ بصمات الأصابع", "Fingerprint reader"], false],
      [["قابل للتحويل/هجين", "Convertible / hybrid"], false],
    ],
  },
];

function renderValue(value) {
  if (typeof value !== "boolean") {
    const text = document.createElement("bdi");
    text.textContent = local(...value);
    return text;
  }

  const badge = document.createElement("span");
  badge.className = "answer";
  badge.dataset.value = value ? "yes" : "no";
  badge.textContent = value ? local("نعم", "Yes") : local("لا", "No");

  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", value ? "#i-check-dot" : "#i-cross-dot");
  icon.append(use);
  badge.append(icon);
  return badge;
}

const contents = document.getElementById("groups");
for (const [index, group] of groups.entries()) {
  const section = document.createElement("section");
  const heading = document.createElement("h2");
  heading.id = `group-${index + 1}`;
  heading.textContent = local(...group.title);
  const table = document.createElement("table");
  table.setAttribute("aria-labelledby", heading.id);
  const body = table.createTBody();

  for (const [label, value] of group.facts) {
    const row = body.insertRow();
    const header = document.createElement("th");
    header.scope = "row";
    const labelText = document.createElement("bdi");
    labelText.textContent = local(...label);
    header.append(labelText);
    row.append(header);
    row.insertCell().append(renderValue(value));
    if (group.tall || typeof value === "boolean") row.className = "tall";
  }

  if (index === 0) body.rows[0].className = "product-name";
  section.append(heading, table);
  contents.append(section);
}
