// S006: the confirmation over the last step of a new price quote (the S005 page). Sample data only.
"use strict";
{
  const { L, esc, icon } = Kit;
  const ar = Frame.lang === "ar";
  const step = 2;
  // The other steps, and the list of quotes, are pages of their own.
  const to = (code) => `../${code === "s002" ? "s002-s011" : "s003-s007"}/index.html?frame=${code}&amp;lang=${Frame.lang}`;

  // Plain drawings of this folder.
  const own = {
    store: '<path d="M5.200 2.200h12.600c2 0 4 3.200 4 6.200 0 2.300-1.600 3.800-3.600 3.800-1.600 0-2.800-.4-3.700-.9-.9.5-1.800.9-3 .9s-2.100-.4-3-.9c-.9.5-2.100.9-3.700.9-2 0-3.600-1.500-3.600-3.800 0-3 2-6.200 4-6.200Z" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="2" stroke-linecap="butt" d="M2.700 11v6.900a3.500 3.500 0 0 0 3.500 3.500h10.600a3.500 3.500 0 0 0 3.500-3.500V11"/><path stroke-width="1.900" d="M8.400 16.600c1.300 1.300 4.900 1.300 6.200 0"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 8 8 5 8-5"/>',
    calendar: '<rect x="3" y="4" width="18" height="17" rx="4"/><path d="M8 2v4M16 2v4M3 10h18M8 15h8"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4Z"/>',
    send: '<path d="M21 3 3 10l7 3 3 8ZM21 3l-11 10"/>',
    back: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    upload: '<path d="M6 11v7a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3h-4M3 6l3-3 3 3M6 3v8"/>',
    info: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path class="q-info-i" stroke="#fff" stroke-width="2.200" d="M12 11v6M12 7.200h.01"/>',
    riyal: '<path d="M10 3v14l-7 2M15 3v12M3 12l18-4M3 15.500l18-4M15 20l6-1.500"/>',
  };
  const ic = (name, cls = "", width = 1.5) => own[name]
    ? `<svg class="k-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${own[name]}</svg>`
    : icon(name, cls, width);

  // What the person chose stays while the tab is open, so it follows them between steps.
  const KEY = "souqak-s003-quote";
  let state = {};
  try { state = JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { state = {}; }
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage is off */ } };
  state.qty ||= {};

  const cities = [
    ["المدينة المنورة", "Madinah"], ["الرياض", "Riyadh"], ["الرياض", "Riyadh"], ["جدة", "Jeddah"],
    ["تبوك", "Tabuk"], ["أبها", "Abha"], ["الخبر", "Khobar"], ["الدمام", "Dammam"],
  ];
  const trader = (i) => ({ name: L(`تاجر تجريبي ${i + 1}`, `Sample trader ${i + 1}`), city: L(`${cities[i % 8][0]}. السعودية`, `${cities[i % 8][1]}, Saudi Arabia`) });
  const chosen = () => trader(state.trader ?? 2);

  // ---------- products and totals ----------
  const item = (ar1, en1) => L(ar1, en1);
  const base = [
    [item("لوحة مفاتيح", "Keyboard"), "sw-987654", 220, 420], [item("سماعة رأس", "Headset"), "sw-654321", 190, 420],
    ...[1, 2, 3].map(() => [item("محرك أقراص", "Disk drive"), "sw-445566", 170, 420]),
    ...[1, 2, 3].map(() => [item("معالج Intel", "Intel processor"), "sw-778899", 300, 120]),
    [item("معالج Intel", "Intel processor"), "sw-778899", 250, 420],
  ].map(([name, sku, price, stock], i) => ({ id: `r${i}`, name, sku, price, stock, first: 50 }));
  const bag = L("حقيبة يد جلدية فاخرة، لون أسود", "Premium leather handbag, black");
  const picks = ["electronics", "furniture", "clothing", "perfume", "clothing", "furniture"].map((category, i) => ({ id: `p${i}`, name: bag, sku: `OC-00${i + 1}`, price: 299, stock: 580, category, first: 10 }));
  const rows = () => [...base, ...picks.filter((p) => (state.added || []).includes(p.id))];
  const qty = (row) => state.qty[row.id] ?? row.first;

  const amount = (n) => new Intl.NumberFormat(ar ? "ar-EG" : "en-US", { maximumFractionDigits: 2 }).format(n);
  const riyals = (n) => L(`${amount(n)} ر.س`, `SAR ${amount(n)}`);
  const digits = (text) => text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  // The shipping cost as written: Arabic digits, a decimal comma or thousands commas. null when it is not a cost.
  const shipping = () => {
    const text = digits(String(state.ship ?? "15.00")).replace(/٫/g, ".").replace(/٬/g, ",").trim();
    if (/^[1-9]\d{0,2}(,\d{3})+(\.\d{0,2})?$/.test(text)) return Number(text.replace(/,/g, ""));
    return /^(\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(text) ? Number(text.replace(",", ".")) : null;
  };
  function totals() {
    const list = rows();
    const sub = list.reduce((sum, row) => sum + qty(row) * row.price, 0);
    const save5 = Math.round(sub * 5) / 100;
    const ship = shipping();
    return { count: list.length, sub, save5, ship, total: ship === null ? null : sub - save5 + ship };
  }
  function showTotals() {
    const t = totals();
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set("t-count", L(`المجموع الفرعي (${t.count} عناصر)`, `Subtotal (${t.count} items)`));
    set("t-sub", riyals(t.sub));
    set("t-save", `-${riyals(t.save5)}`);
    const known = t.ship !== null;
    set("t-ship", !known ? L("غير محدد", "Not set") : t.ship ? riyals(t.ship) : `${riyals(0)} ${L("(مجاني)", "(free)")}`);
    set("t-total", known ? riyals(t.total) : L("غير محدد", "Not set"));
    const cost = document.getElementById("ship");
    if (cost) {
      if (known) cost.removeAttribute("aria-invalid");
      else cost.setAttribute("aria-invalid", "true");
      set("ship-error", known ? "" : L("اكتب رقمًا من 0 فأكثر، مثل 15 أو 12.50. الرقم 0 يعني شحنًا مجانيًا.", "Enter a number from 0 up, such as 15 or 12.50. 0 means free shipping."));
    }
  }

  // ---------- shared parts ----------
  const names = [L("اختيار التاجر", "Choose trader"), L("إضافة المنتجات", "Add products"), L("تفاصيل العرض", "Quote details")];
  const steps = `<ol class="q-steps" aria-label="${L("خطوات إنشاء عرض السعر", "Quote steps")}">${names.map((name, i) => {
    const state_ = i < step ? "done" : i === step ? "now" : "later";
    const lines = i < 2 ? `<span class="q-line a ${2 * i < 2 * step + 1 ? "on" : ""}"></span><span class="q-line b ${2 * i + 1 < 2 * step + 1 ? "on" : ""}"></span>` : "";
    return `<li class="${state_}"${i === step ? ' aria-current="step"' : ""}><span class="q-dot">${i + 1}</span><span class="q-label">${name}</span>${i < step ? `<span class="vf-sr">${L("مكتملة", "done")}</span>` : ""}${lines}</li>`;
  }).join("")}</ol>`;
  const top = `<div class="k-head q-head"><div><h1>${L("إنشاء عرض سعر", "Create a quote")}</h1><p><span>${L("عروض الاسعار", "Quotes")}</span> <span aria-hidden="true">/</span> <b>${L("إنشاء عرض سعر", "Create a quote")}</b></p></div></div>${steps}`;

  const draft = `<button type="button" class="q-btn q-soft q-draft" disabled aria-describedby="foot-note">${ic("bookmark")}<span>${L("حفظ كمسودة", "Save as draft")}</span></button>`;
  const foot = (buttons, note, first = "") => `<div class="q-foot">${first}<p class="vf-note" id="foot-note">${note}</p>${buttons}</div>`;
  const backTo = (code) => `<a class="q-btn q-line-btn" href="${to(code)}">${ic("back", "k-flip")}<span>${L("العودة", "Back")}</span></a>`;

  const aside = () => {
    const who = chosen();
    return `<div class="q-side">
    <section class="k-card q-trader" aria-labelledby="trader-h"><h2 id="trader-h">${L("التاجر المختار", "Chosen trader")}</h2>
      <span class="q-ring">${ic("store")}</span>
      <p class="q-name"><span>${who.name}</span><span class="q-verified">${ic("check", "", 3)}<span class="vf-sr">${L("موثق", "Verified")}</span></span></p>
      <p class="q-meta">${ic("mail")}<bdi dir="ltr">shopper@example.com</bdi></p>
      <p class="q-meta">${ic("calendar")}<span>${L("منذ سبتمبر 2026", "Since September 2026")}</span></p>
      <a class="q-btn q-line-btn q-change" href="${to("s003")}">${L("تغيير التاجر", "Change trader")}</a></section>
    <section class="k-card q-summary" aria-labelledby="sum-h"><h2 id="sum-h">${L("ملخص العرض", "Quote summary")}</h2>
      <dl aria-live="polite"><div><dt id="t-count"></dt><dd id="t-sub"></dd></div>
      <div class="q-saving"><dt>${L("التوفير", "Savings")}<button type="button" class="q-info" aria-expanded="false" aria-controls="save-help" aria-label="${L("كيف حُسب التوفير", "How savings are worked out")}">${ic("info")}</button></dt><dd id="t-save"></dd></div>
      <p class="vf-note" id="save-help" hidden>${L("خصم تجريبي 5% على المجموع الفرعي.", "A sample 5% discount on the subtotal.")}</p>
      <div class="q-ship"><dt>${L("الشحن", "Shipping")}</dt><dd id="t-ship"></dd></div>
      <div class="q-total"><dt>${L("الإجمالي المقدر", "Estimated total")}</dt><dd id="t-total"></dd></div></dl></section></div>`;
  };

  // ---------- the form ----------
  const options = (list, now) => list.map(([value, text]) => `<option value="${value}" ${value === now ? "selected" : ""}>${text}</option>`).join("");
  const field = (id, label, control, cls = "") => `<div class="q-field ${cls}"><label for="${id}">${label}</label>${control}</div>`;
  const termsBody = () => `<div class="q-page">${top}<div class="q-cols">
    <section class="k-card q-panel" aria-labelledby="terms-h"><div class="q-panel-head"><div><h2 id="terms-h">${L("تفاصيل العرض", "Quote details")}</h2><p class="q-sub">${L("حدد شروط العرض والمعلومات الأساسية", "Set the terms and basic information")}</p></div></div>
    <div class="q-terms">
      ${field("date", L("تاريخ صلاحية العرض", "Quote valid until"), `<span class="q-input"><input id="date" data-k="date" type="text" dir="ltr" placeholder="DD / MM / YYYY" value="${esc(state.date ?? "04 / 06 / 2024")}">${ic("calendar", "q-end")}</span>`)}
      ${field("currency", L("العملة", "Currency"), `<span class="q-input"><select id="currency" disabled aria-describedby="currency-note"><option value="SAR">${L("ريال سعودي (SAR)", "Saudi riyal (SAR)")}</option></select>${ic("down", "q-end")}</span><p class="vf-note" id="currency-note">${L("غير متاحة: لا توجد أسعار صرف هنا.", "Unavailable: no exchange rates here.")}</p>`, "q-currency")}
      ${field("delivery", L("صلاحية التسليم", "Delivery time"), `<span class="q-input"><select id="delivery" data-k="delivery">${options([["5", L("5 - 7 أيام", "5 to 7 days")], ["10", L("10 - 14 يوم", "10 to 14 days")], ["30", L("خلال 30 يوم", "Within 30 days")]], state.delivery ?? "5")}</select>${ic("down", "q-end")}</span>`)}
      ${field("ship", L("تكلفة الشحن", "Shipping cost"), `<span class="q-input q-money">${ic("riyal")}<input id="ship" data-k="ship" type="text" inputmode="decimal" aria-describedby="ship-error" value="${esc(state.ship ?? "15.00")}"></span><p class="q-error" id="ship-error" role="status"></p>`)}
      ${field("notes", L("ملاحظات (اختياري)", "Notes (optional)"), `<textarea id="notes" data-k="notes" placeholder="${L("أضف أي ملاحظات أو معلومات إضافية يرغب المشتري بمعرفتها ...", "Add any notes or extra details the buyer should know ...")}">${esc(state.notes ?? "")}</textarea>`, "q-wide")}
      <div class="q-drop q-wide" id="drop"><input id="files" class="vf-sr" type="file" multiple accept=".pdf,.jpg,.jpeg,.png"><label for="files">${ic("upload")}<strong>${L("رفع المرفقات (اختياري)", "Attach files (optional)")}</strong><span>${L("اسحب الملفات هنا أو اضغط للاختيار", "Drag files here or click to choose")}</span><span>${L("ملفات PDF حتى 10MB. JPG, PNG (الحد الأقصى 10 ملفات)", "PDF, JPG, PNG up to 10MB (10 files at most)")}</span></label><ul id="file-list" aria-label="${L("الملفات المختارة", "Chosen files")}"></ul><p class="vf-note" id="file-note" role="status"></p></div>
    </div></section>
    ${aside()}</div></div>
    ${foot(`${backTo("s004")}<button type="button" class="q-btn q-main q-send" id="send" aria-haspopup="dialog">${ic("send")}<span>${L("إرسال العرض للتاجر", "Send quote to trader")}</span></button>`, L("حفظ المسودة غير متاح في المعاينة.", "Saving a draft is unavailable in this preview."), draft)}`;

  // ---------- the confirmation ----------
  const done = `<div class="d-shade" id="done" hidden><div class="d-dialog" role="dialog" aria-modal="true" aria-labelledby="done-h" aria-describedby="done-text done-number done-note" tabindex="-1">
    <div class="d-top"><button type="button" class="d-close" data-close aria-label="${L("إغلاق", "Close")}">${ic("close")}</button><p class="vf-note" id="done-note">${L("مثال تجريبي: لم يُرسل أي عرض", "Sample only: no quote was sent")}</p></div>
    <div class="d-art"></div>
    <h2 id="done-h">${L("تم إنشاء عرض السعر بنجاح!", "Quote created successfully!")}</h2>
    <p class="d-text" id="done-text">${L("تم إرسال العرض للتاجر وسيقوم بمراجعته والرد عليك قريباً", "The quote was sent to the trader, who will review it and reply soon")}</p>
    <p class="d-number" id="done-number">${L("رقم العرض", "Quote number")}: <bdi dir="ltr">Q-2024-00015</bdi></p>
    <div class="d-actions"><a class="q-btn q-main" href="${to("s002")}">${L("العودة للعروض", "Back to quotes")}</a><a class="q-btn d-new" id="new" href="${to("s003")}">${L("إنشاء عرض جديد", "Create a new quote")}</a></div></div></div>`;

  Frame.page({
    menu: "supplier",
    current: "quotes",
    height: 1202,
    title: { ar: "تم إنشاء عرض السعر", en: "Quote created" },
    body: termsBody(),
    after: done,
  });

  const all = (sel, from = document) => [...from.querySelectorAll(sel)];
  const $ = (sel) => document.querySelector(sel);

  showTotals();
  const info = $(".q-info");
  info.addEventListener("click", () => {
    const open = info.getAttribute("aria-expanded") !== "true";
    info.setAttribute("aria-expanded", String(open));
    $("#save-help").hidden = !open;
  });

  $(".q-terms").addEventListener("input", (event) => {
    const key = event.target.dataset.k;
    if (!key) return;
    state[key] = event.target.value;
    save();
    showTotals();
  });
  // Files stay on this device: the page only shows their names.
  let files = [];
  const input = $("#files");
  const list = $("#file-list");
  const show = () => {
    list.innerHTML = files.map((f, i) => `<li><bdi>${esc(f.name)}</bdi><button type="button" data-i="${i}" aria-label="${L("إزالة", "Remove")} ${esc(f.name)}">${ic("close")}</button></li>`).join("");
  };
  const take = (incoming) => {
    const good = [...incoming].filter((f) => /\.(pdf|jpe?g|png)$/i.test(f.name) && f.size <= 10 * 1024 * 1024);
    const skipped = incoming.length - good.length + Math.max(0, files.length + good.length - 10);
    files = [...files, ...good].slice(0, 10);
    $("#file-note").textContent = skipped ? L(`لم تُضف ${skipped} ملفات: النوع أو الحجم أو العدد.`, `${skipped} not added: type, size or count.`) : "";
    show();
  };
  input.addEventListener("change", () => { take(input.files); input.value = ""; });
  const drop = $("#drop");
  drop.addEventListener("dragover", (event) => event.preventDefault());
  drop.addEventListener("drop", (event) => { event.preventDefault(); take(event.dataTransfer.files); });
  list.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    files.splice(Number(button.dataset.i), 1);
    $("#file-note").textContent = "";
    show();
    (list.querySelector("button") || input).focus();
  });

  // The dialog is open at the plain address. Closing it shows the whole page and is kept in the address,
  // so a reload and the language link stay on the page. "Send quote to trader" opens it again.
  const shade = $("#done");
  const dialog = shade.querySelector(".d-dialog");
  const opener = $("#send");
  const behind = [$(".vf-header"), $(".vf-body")];
  const address = (closed) => {
    for (const [lang, set] of [[Frame.lang, (url) => history.replaceState(null, "", url)], [ar ? "en" : "ar", (url) => ($(".vf-lang").href = url)]]) {
      const query = new URLSearchParams(location.search);
      query.set("lang", lang);
      if (closed) query.set("dialog", "closed");
      else query.delete("dialog");
      set(`?${query}`);
    }
  };
  // A quote whose shipping cost cannot be read is not confirmed: no dialog, and no "created" in the tab title.
  const created = document.title;
  const notCreated = () => { document.title = created.replace(/[^|]*$/, L(" إنشاء عرض سعر", " Create a quote")); };
  const refuse = () => {
    notCreated();
    address(true);
    // The field comes into view with its label and its message.
    $("#ship").focus({ preventScroll: true });
    $("#ship").closest(".q-field").scrollIntoView({ block: "nearest" });
  };
  const open = () => {
    document.title = created;
    shade.hidden = false;
    behind.forEach((el) => (el.inert = true));
    document.documentElement.classList.add("d-locked");
    dialog.scrollTop = 0;
    dialog.focus({ preventScroll: true });
  };
  const close = () => {
    shade.hidden = true;
    behind.forEach((el) => (el.inert = false));
    document.documentElement.classList.remove("d-locked");
    address(true);
    // Scrolls only when the button is out of view.
    opener.focus();
  };
  opener.addEventListener("click", () => {
    if (shipping() === null) { refuse(); return; }
    address(false);
    open();
  });
  $("[data-close]").addEventListener("click", close);
  // A new quote starts empty.
  $("#new").addEventListener("click", () => { try { sessionStorage.removeItem(KEY); } catch { /* storage is off */ } });
  // On the document, because a click beside the dialog takes the focus out of it.
  document.addEventListener("keydown", (event) => {
    if (shade.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key !== "Tab") return;
    const stops = all("button, a[href]", dialog);
    const first = stops[0];
    const last = stops[stops.length - 1];
    const now = document.activeElement;
    if (!dialog.contains(now)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && (now === first || now === dialog)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && now === last) { event.preventDefault(); first.focus(); }
  });
  const closed = Frame.params.get("dialog") === "closed";
  if (shipping() === null) (closed ? notCreated : refuse)();
  else if (!closed) open();
}
