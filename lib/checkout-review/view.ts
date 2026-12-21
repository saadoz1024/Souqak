import type { createOrderDraftReaderV1 } from "../../tests/fixtures/order-draft-reader-v1.ts";

type Draft = Awaited<ReturnType<ReturnType<typeof createOrderDraftReaderV1>["readOwn"]>>;
type Locale = "ar" | "en";

function escapeText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function frame(locale: Locale, title: string, content: string) {
  return `<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Souqak</title><link rel="stylesheet" href="/storefront.css">
<link rel="stylesheet" href="/controls.css"><link rel="stylesheet" href="/review.css"></head>
<body><main class="collection review"><header class="between"><h1>${title}</h1></header>
<div class="collectionBody">${content}</div></main></body></html>`;
}

export function renderFixtureEntry(locale: Locale, reviewPath: string, stalePath: string, signedIn: boolean) {
  const ar = locale === "ar";
  return frame(locale, ar ? "مراجعة الطلب التجريبي" : "Review a sample order", `
    <nav aria-label="${ar ? "اللغة" : "Language"}"><a class="outline" href="/${ar ? "en" : "ar"}"
      lang="${ar ? "en" : "ar"}">${ar ? "English" : "العربية"}</a></nav>
    ${signedIn ? `<p><a class="primary" href="${reviewPath}">${ar ? "مراجعة الطلب" : "Review order"}</a></p>
    <p><a class="outline" href="${stalePath}">${ar ? "فتح مراجعة قديمة" : "Open an older revision"}</a></p>` : ""}
    <form method="post" aria-label="${ar ? "حسابات تجريبية" : "Sample accounts"}">
      <button class="outline" formaction="/${locale}/shopper/a">${ar ? "الدخول بالمتسوق الأول" : "Continue as shopper A"}</button>
      <button class="outline" formaction="/${locale}/shopper/b">${ar ? "الدخول بالمتسوق الثاني" : "Continue as shopper B"}</button>
    </form>`);
}

export function renderOrderReview(locale: Locale, state: Draft | "unavailable" | "denied") {
  const ar = locale === "ar";
  const title = ar ? "مراجعة الطلب" : "Order review";
  const back = `<p><a class="outline" href="/${locale}">${ar ? "العودة" : "Back"}</a></p>`;
  const unavailable = ar ? "غير متاح" : "Unavailable";
  if (state === "denied") {
    return frame(locale, title, `<p>${ar ? "هذه المراجعة غير متاحة." : "This review is unavailable."}</p>${back}`);
  }
  if (state === "unavailable") {
    return frame(locale, title, `<p>${ar ? "لم تعد هذه النسخة من المراجعة متاحة. افتح أحدث مراجعة للطلب." :
      "This revision is unavailable. Open the latest order review."}</p>${back}`);
  }

  const format = new Intl.NumberFormat(ar ? "ar-SA" : "en-SA", { style: "currency", currency: state.currency });
  const money = (amount: number | null) => amount === null ? unavailable : `<bdi>${format.format(amount / 100)}</bdi>`;
  const lines = state.lines.map((line) => `<li class="reviewLine">
    <strong><bdi>${escapeText(line.slug)}</bdi></strong>
    <span>${ar ? "الكمية" : "Quantity"} <bdi>${line.quantity}</bdi></span>
    <span>${ar ? "سعر الوحدة" : "Unit price"} ${money(line.unitHalalas)}</span>
    <span>${ar ? "مجموع المنتج" : "Line total"} ${money(line.lineHalalas)}</span></li>`).join("");
  return frame(locale, title, `
    <section class="basketSeller" aria-labelledby="review-seller">
      <h2 id="review-seller"><bdi>${escapeText(state.merchantId)}</bdi></h2>
      ${lines ? `<ul class="reviewLines">${lines}</ul>` : `<p>${ar ? "لا توجد منتجات." : "There are no items."}</p>`}
    </section>
    <section class="basketEstimate" aria-labelledby="review-summary">
      <h2 id="review-summary">${ar ? "ملخص الطلب" : "Order summary"}</h2>
      <dl>
        <div><dt>${ar ? "المجموع الفرعي" : "Subtotal"}</dt><dd>${money(state.subtotalHalalas)}</dd></div>
        <div><dt>${ar ? "الشحن" : "Shipping"}</dt><dd>${money(state.shippingHalalas)}</dd></div>
        <div><dt>${ar ? "الضريبة" : "Tax"}</dt><dd>${money(state.taxHalalas)}</dd></div>
        <div><dt>${ar ? "الإجمالي النهائي" : "Final total"}</dt><dd>${money(state.totalHalalas)}</dd></div>
      </dl>
    </section>
    <button class="primary" disabled aria-describedby="demo-ordering">${ar ? "تأكيد الطلب" : "Place order"}</button>
    <p class="orderingNote" id="demo-ordering">${ar ? "نسخة تجريبية. الطلب والدفع غير متاحين." :
      "Local demo. Ordering and payment are unavailable."}</p>${back}`);
}
