import type { createBasketImportRecovery } from "../server/basket-import-recovery.ts";

type Locale = "en" | "ar";
type Scenario = "replaced" | "unpublished";
type Recovery = Awaited<ReturnType<ReturnType<typeof createBasketImportRecovery>["read"]>>;
const text = {
  en: {
    title: "Import device basket", language: "العربية", shopperA: "Continue as shopper A",
    shopperB: "Continue as shopper B", replaced: "Replaced listing", unpublished: "Unpublished listing",
    denied: "This device basket is unavailable for this account.",
    failed: "The basket could not be updated. Open it again to check the current basket.",
    ready: "Import the items saved on this device.",
    unavailable: "An item is no longer available. Your account basket stayed unchanged.",
    imported: "Device items imported.", import: "Import items",
    replacement: "Select the replacement headphones and import",
    alternative: "Select the available reading lamp and import",
    basket: "Account basket", empty: "Your basket is empty.", quantity: "Quantity", back: "Back",
    items: { "account-item": "Travel mug", "device-item": "Notebook",
      "headphones": "Headphones", "reading-lamp": "Reading lamp" },
  },
  ar: {
    title: "استيراد سلة الجهاز", language: "English", shopperA: "المتابعة بالمتسوق الأول",
    shopperB: "المتابعة بالمتسوق الثاني", replaced: "منتج استُبدل", unpublished: "منتج أُلغي نشره",
    denied: "سلة الجهاز هذه غير متاحة لهذا الحساب.",
    failed: "تعذر تحديث السلة. افتحها مرة أخرى للتحقق من محتوياتها الحالية.",
    ready: "استورد المنتجات المحفوظة على هذا الجهاز.",
    unavailable: "أحد المنتجات لم يعد متاحًا. بقيت سلة حسابك كما هي.",
    imported: "تم استيراد منتجات الجهاز.", import: "استيراد المنتجات",
    replacement: "اختيار سماعات الرأس البديلة والاستيراد",
    alternative: "اختيار مصباح القراءة المتاح والاستيراد",
    basket: "سلة الحساب", empty: "سلتك فارغة.", quantity: "الكمية", back: "رجوع",
    items: { "account-item": "كوب سفر", "device-item": "دفتر",
      "headphones": "سماعات رأس", "reading-lamp": "مصباح قراءة" },
  },
};

function frame(locale: Locale, content: string) {
  return `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text[locale].title} | Souqak</title><link rel="stylesheet" href="/storefront.css">
<link rel="stylesheet" href="/controls.css"></head>
<body><main class="wrap collection"><header class="between"><h1>${text[locale].title}</h1></header>
<div class="collectionBody">${content}</div></main></body></html>`;
}

export function renderEntry(locale: Locale, ownsDraft: boolean) {
  const t = text[locale];
  const other = locale === "en" ? "ar" : "en";
  return frame(locale, `<p><a class="outline" href="/${other}" lang="${other}">${t.language}</a></p>
  ${ownsDraft ? `<p><a class="primary" href="/${locale}/basket-import/replaced">${t.replaced}</a></p>
    <p><a class="outline" href="/${locale}/basket-import/unpublished">${t.unpublished}</a></p>` : ""}
  <form method="post"><button class="outline" formaction="/${locale}/shopper/a">${t.shopperA}</button>
    <button class="outline" formaction="/${locale}/shopper/b">${t.shopperB}</button></form>`);
}

export function renderImport(locale: Locale, scenario: Scenario, result: Recovery | "denied" | "failed") {
  const t = text[locale];
  const back = `<p><a class="outline" href="/${locale}">${t.back}</a></p>`;
  if (typeof result === "string") return frame(locale, `<p>${t[result]}</p>${back}`);

  const target = `/${locale}/basket-import/${scenario}`;
  const number = new Intl.NumberFormat(locale);
  const rows = result.items.map(({ slug, quantity }) => {
    const name = Object.hasOwn(t.items, slug) ? t.items[slug as keyof typeof t.items] : "";
    return `<li>${name} · ${t.quantity} <bdi>${quantity === null ? "—" : number.format(quantity)}</bdi></li>`;
  }).join("");
  return frame(locale, `<section class="basketSeller" aria-labelledby="account-basket">
    <h2 id="account-basket">${t.basket}</h2>
    ${rows ? `<ul>${rows}</ul>` : `<p>${t.empty}</p>`}
  </section><p role="status">${t[result.state]}</p>
  ${result.state === "imported" ? "" : `<form method="post" action="${target}/${result.state === "ready" ? "import" : "reselect"}">
    <button class="primary">${result.state === "ready" ? t.import : scenario === "replaced" ? t.replacement : t.alternative}</button>
  </form>`}${back}`);
}
