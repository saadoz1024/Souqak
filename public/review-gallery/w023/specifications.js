const english = new URLSearchParams(location.search).get("lang") === "en";
const language = english ? "en" : "ar";

function local(arabic, englishText) {
  return english ? englishText : arabic;
}

document.documentElement.lang = language;
document.documentElement.dir = english ? "ltr" : "rtl";
document.title = local("المواصفات", "Specifications");
document.getElementById("page-title").textContent = document.title;
document.getElementById("fixture-note").textContent = local(
  "بيانات منتج خيالية",
  "Fictional product data",
);

const languageLink = document.getElementById("language");
languageLink.href = english ? "?lang=ar" : "?lang=en";
languageLink.lang = english ? "ar" : "en";
languageLink.dir = english ? "rtl" : "ltr";
languageLink.textContent = local("English", "العربية");

const sectionNames = [
  ["حول", "About"],
  ["المواصفات", "Specifications"],
  ["المراجعات", "Reviews"],
  ["تحذيرات", "Warnings"],
  ["قارن", "Compare"],
];

const sectionList = document.getElementById("sections");
for (const [arabic, englishText] of sectionNames) {
  const item = document.createElement("li");
  item.textContent = local(arabic, englishText);
  if (englishText === "Specifications") {
    item.id = "active-section";
    item.setAttribute("aria-current", "true");
  }
  sectionList.append(item);
}

document.getElementById("specifications").setAttribute("aria-labelledby", "active-section");

const groups = [
  {
    title: ["المنتجات", "Products"],
    facts: [
      [
        ["اسم المنتج", "Product name"],
        [
          "حاسوب سدرة المحمول من مدار، بشاشة ١٤ بوصة ومعالج ثماني النواة وذاكرة ١٦ جيجابايت وقرص SSD بسعة ٥١٢ جيجابايت",
          "Madar Sidra laptop with a 14-inch display, eight-core processor, 16 GB memory and a 512 GB SSD",
        ],
      ],
      [["العلامة التجارية", "Brand"], ["مدار", "Madar"]],
    ],
  },
  {
    title: ["خصائص المنتجات", "Product properties"],
    facts: [
      [["السلسلة", "Series"], ["سدرة", "Sidra"]],
      [["سنة الإصدار", "Release year"], ["٢٠٢٦", "2026"]],
      [["اللون", "Color"], ["رمادي", "Gray"]],
      [["لون الشركة المصنعة", "Manufacturer color"], ["رمادي صخري", "Slate gray"]],
      [["لوحة الأرقام", "Numeric keypad"], false],
      [["حجم الشاشة", "Screen size"], ["١٤ بوصة", "14 inches"]],
      [["نظام التشغيل", "Operating system"], ["مدار أو إس", "Madar OS"]],
    ],
  },
  {
    title: ["التخزين", "Storage"],
    facts: [
      [["قارئ بطاقات الذاكرة", "Memory card reader"], true],
      [["نوع القرص الصلب", "Drive type"], ["SSD", "SSD"]],
      [["حجم SSD", "SSD capacity"], ["٥١٢ جيجابايت", "512 GB"]],
      [["محرك الأقراص البصرية", "Optical drive"], ["لا شيء", "None"]],
    ],
  },
  {
    title: ["الميزات", "Features"],
    facts: [
      [["TPM 2.0", "TPM 2.0"], true],
      [["لوحة مفاتيح مضاءة", "Backlit keyboard"], true],
      [["التعرف على الوجه", "Facial recognition"], false],
      [["قارئ بصمات الأصابع", "Fingerprint reader"], true],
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
  badge.className = "badge";
  badge.dataset.value = value ? "yes" : "no";
  badge.textContent = value ? local("نعم", "Yes") : local("لا", "No");

  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = value ? "✓" : "×";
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
  }

  if (index === 0) body.rows[0].className = "product-name";
  section.append(heading, table);
  contents.append(section);
}
