/* V030 supplier directory, V031 supplier profile and catalog, V032 quote request. */
(() => {
  "use strict";
  const K = window.Kit, { t } = K;
  const ASK = ["طلب عرض سعر", "Request a quote"];
  const SUPPLIERS = ["الموردين", "Suppliers"];
  const STORE = ["المتجر الرسمي لأبل", "Apple official store"];
  const HOME = ["الصفحة الرئيسية", "Home"];
  const chat = `../v036/index.html?lang=${K.lang}`;
  const RATE = ["التقييم", "Rating"], ITEMS = ["منتج", "products"], ORDERS = ["طلب", "orders"];
  const picks = [
    { key: "cat", label: ["التصنيف:", "Category:"], options: [["الكل", "All"], { value: "perfume", text: ["العطور", "Perfume"] }, { value: "care", text: ["العناية الشخصية", "Personal care"] }, { value: "makeup", text: ["المكياج", "Make-up"] }, { value: "oud", text: ["البخور والعود", "Incense and oud"] }] },
    { key: "price", label: ["نطاق الأدنى:", "Minimum:"], options: [["أي سعر", "Any price"], { value: "low", text: ["أقل من 500", "Under 500"] }, { value: "high", text: ["500 فأكثر", "500 or more"] }] },
  ];

  const row = (ar, en, tone, arP, enP, items, rate, orders, cat, price) => ({
    name: [ar, en], tone, place: [arP, enP],
    facts: [[{ b: items }, ITEMS], [{ star: 1 }, { b: rate }, RATE], [{ b: orders }, ORDERS]],
    action: { text: ["عرض المنتجات", "View products"], icon: "package", href: K.url("v031") },
    tags: { cat, price, rate: +rate, ok: 1, top: +rate >= 4.5 },
  });
  const directory = {
    title: SUPPLIERS,
    sub: ["ابحث عن أفضل الموردين واطلب عروض أسعار تنافسية", "Find the best suppliers and request competitive quotes"],
    action: { text: ASK, icon: "square-plus", href: K.url("v032") },
    filters: { search: ["ابحث عن مورد ...", "Search for a supplier ..."], picks, more: { checks: [{ key: "ok", text: ["موردون موثّقون فقط", "Verified suppliers only"] }, { key: "top", text: ["التقييم 4.5 فأعلى", "Rated 4.5 or higher"] }] } },
    chips: [{ text: ["الكل", "All"] }, { key: "perfume", text: ["العطور", "Perfume"] }, { key: "care", text: ["العناية الشخصية", "Personal care"] }, { key: "makeup", text: ["المكياج", "Make-up"] }, { key: "oud", text: ["البخور والعود", "Incense and oud"] }],
    cards: [
      row(...STORE, "dark", "المملكة العربية السعودية", "Saudi Arabia", "564", "4.8", "452", "perfume", "high"),
      row("سوق .كوم", "Souq.com", "green", "مصر", "Egypt", "210", "4.5", "789", "care", "low"),
      row("الأسواق الحرة", "Duty free", "green", "الأردن", "Jordan", "210", "4.2", "963", "makeup", "high"),
      row("موقع نون", "Noon", "green", "الإمارات", "United Arab Emirates", "567", "4.4", "654", "oud", "low"),
      row("أمازون", "Amazon", "green", "الإمارات", "United Arab Emirates", "872", "4.9", "456", "perfume", "low"),
      row("متجر 6th Street", "6th Street", "green", "عمان", "Oman", "50", "4.1", "147", "care", "high"),
      row("هارفي نيكولز", "Harvey Nichols", "green", "الكويت", "Kuwait", "143", "4.6", "321", "makeup", "high"),
      row("مكتبة جرير", "Jarir Bookstore", "green", "السعودية", "Saudi Arabia", "320", "4.7", "123", "oud", "low"),
      row("موقع سنتر بوينت", "Centrepoint", "green", "السعودية", "Saudi Arabia", "430", "4.3", "852", "perfume", "high"),
    ],
  };

  const MESSAGE = { text: ["مراسلة المورد", "Message supplier"], icon: "message-circle-more", href: chat };
  const hero = (actions, level) => ({
    name: STORE, tone: "green", level, place: ["المملكة العربية السعودية - جدة", "Saudi Arabia - Jeddah"],
    facts: [[{ b: "564" }, ITEMS], [{ star: 1 }, { b: "4.8" }, RATE], [{ b: "452" }, ORDERS], [["تاجر منذ 3 سنوات", "Trading for 3 years"]]],
    actions,
  });
  const good = (pic, cat, price) => ({ name: ["حقيبة يد جلدية فاخرة، لون أسود", "Luxury leather handbag, black"], pic, price: "299", least: ["الحد الأدنى: 12 قطعة", "Minimum: 12 pieces"], action: { text: ASK, href: K.url("v032") }, tags: { cat, price, rate: 4, ok: 1 } });
  const profile = () => K.profile({
    crumbs: [{ text: HOME }, { text: SUPPLIERS, href: K.url("v030") }, { text: STORE }],
    hero: hero([{ main: 1, text: ASK, icon: "square-plus", href: K.url("v032") }, MESSAGE]),
    sections: [
      K.kpis([
        { icon: "user", mark: "box", label: ["عميل نشط", "Active customers"], value: "125" },
        { icon: "box", mark: "hidden", label: ["منتج متوفر", "Products available"], value: ["500+", "500+"] },
        { icon: "bag", mark: "hidden", label: ["طلبات مكتملة", "Completed orders"], value: ["320+", "320+"] },
        { icon: "done", mark: "done", label: ["متوسط وقت الرد", "Average reply time"], value: ["ساعتان", "2 hours"] },
        { icon: "clock", mark: "bag", tall: 1, label: ["نسبة الاستجابة", "Response rate"], value: "98%" },
      ]),
      K.filters({ search: ["ابحث عن منتج ...", "Search for a product ..."], picks, more: { checks: [{ key: "ok", text: ["المتوفر الآن فقط", "Available now only"] }] } }),
      K.toolbar({ count: ["512 منتج", "512 products"], sort: { ...K.SORT, options: [{ value: "", text: ["الأحدث", "Newest"] }] } }),
      K.goods([good("slim", "perfume", "low"), good("wide", "care", "low"), good("", "makeup", "high"), good("", "oud", "high"), good("wide", "perfume", "high"), good("", "care", "high"), good("", "makeup", "low"), good("slim", "oud", "low")]),
      K.pager("near"),
    ],
  });

  /* V032 */
  const goodsAsked = [["لوحة مفاتيح ميكانيكية", "Mechanical keyboard"], ["عطر فرست كلاسيك", "First Classic perfume"], ["عطر ليالي الشرقية", "Eastern Nights perfume"]].map((name, id) => ({ id, name, qty: 50 }));
  const LEAST = 50, EACH = 320, OFF = 6200;
  const n = (x) => x.toLocaleString("en-US");
  const line = (g) => `<tr data-id="${g.id}"><td class="q-name"><span class="thumb"></span><span><b>${t(g.name)}</b><small>${t(["100 مل، أو دو بارفان", "100 ml, eau de parfum"])}</small></span></td><td data-l="${t(["السعر التقريبي", "Approximate price"])}"><bdi>120.00</bdi></td><td data-l="${t(["الحد الأدنى للطلب", "Minimum order"])}">${t(["50 قطعة", "50 pieces"])}</td><td class="q-qty" data-l="${t(["الكمية المطلوبة", "Quantity"])}"><div class="stepper" role="group" aria-label="${t(["الكمية: ", "Quantity: "])}${t(g.name)}"><button type="button" data-step="10" aria-label="${t(["زيادة 10", "Add 10"])}">${K.icon("plus", 16, 2)}</button><output>${g.qty}</output><button type="button" data-step="-10" aria-label="${t(["إنقاص 10", "Remove 10"])}">${K.icon("minus", 16, 2)}</button></div><p class="q-error" hidden>${t(["أقل من الحد الأدنى: 50 قطعة", "Below the minimum: 50 pieces"])}</p></td><td class="q-sum" data-l="${t(["إجمالي تقريبي", "Approximate total"])}"><b></b></td><td class="q-act"><button type="button" class="q-del" aria-label="${t(["حذف: ", "Remove: "])}${t(g.name)}">${K.icon("trash", 20)}</button></td></tr>`;
  const quote = () => `${K.crumbs([{ text: HOME }, { text: SUPPLIERS, href: K.url("v030") }, { text: STORE, href: K.url("v031") }, { text: ASK }])}${K.heading({ title: ASK, sub: ["أرسل طلبك للمورد وسيتواصل معك بأفضل عرض سعر", "Send your request and the supplier will reply with the best quote"] })}${K.hero(hero([MESSAGE], "h2"))}
<section class="asked" aria-labelledby="asked-h"><div class="asked-h"><div><h2 id="asked-h">${t(["المنتجات المطلوبة", "Requested products"])}</h2><p>${t(["أضف منتجاتك واستقبل عروض الأسعار.", "Add your products and receive quotes."])}</p></div><a class="btn line" href="${K.url("v031")}">${K.icon("shopping-cart", 20)}<span>${t(["إضافة منتج آخر", "Add another product"])}</span></a></div>
<table class="q-table"><thead><tr>${[["المنتج", "Product"], ["السعر التقريبي", "Approximate price"], ["الحد الأدنى للطلب", "Minimum order"], ["الكمية المطلوبة", "Quantity"], ["إجمالي تقريبي", "Approximate total"], ["إجراءات", "Actions"]].map((x) => `<th scope="col">${t(x)}</th>`).join("")}</tr></thead><tbody>${goodsAsked.map(line).join("")}</tbody></table><p class="empty" id="q-none" hidden>${t(["لا توجد منتجات في الطلب. أضف منتجًا آخر.", "No products in the request. Add another product."])}</p><div class="undo" id="undo" hidden><span></span><button type="button">${t(["تراجع", "Undo"])}</button></div></section>
<div class="q-bar"><div><p class="least">${t(["إجمالي السعر:", "Total price:"])}</p><p class="price big"><bdi id="q-total"></bdi>${K.riyal}</p></div><p class="vf-note" id="q-note">${t(["الحفظ والإرسال غير متاحين في هذه المعاينة.", "Saving and sending are unavailable in this preview."])}</p><button type="button" class="btn grey" disabled aria-describedby="q-note">${K.icon("bookmark", 20)}<span>${t(["حفظ كمسودة", "Save as draft"])}</span></button><button type="button" class="btn main small" disabled aria-describedby="q-note">${K.icon("send", 20)}<span>${t(["إرسال طلب عرض سعر", "Send quote request"])}</span></button></div>`;
  const quoteReady = () => {
    const { $, $$ } = K;
    let last = null;
    const total = () => {
      let all = 0, rows = 0;
      for (const tr of $$(".q-table tbody tr")) {
        const g = goodsAsked[tr.dataset.id];
        $("output", tr).textContent = g.qty;
        $(".q-error", tr).hidden = g.qty >= LEAST;
        $(".q-sum b", tr).innerHTML = `<bdi>${n(g.qty * EACH)}</bdi> ${t(["ر.س", "SAR"])}`;
        if (!tr.hidden) { all += g.qty * EACH; rows += 1; }
      }
      /* The original shows 41,800 for three rows of 16,000, so the sample carries a fixed discount. */
      $("#q-total").textContent = n(Math.max(0, all - (rows ? OFF : 0)));
      $("#q-none").hidden = rows > 0;
    };
    for (const b of $$("[data-step]")) b.addEventListener("click", () => {
      const g = goodsAsked[b.closest("tr").dataset.id];
      g.qty = Math.max(10, g.qty + +b.dataset.step);
      total();
      K.say([`الكمية ${g.qty}`, `Quantity ${g.qty}`]);
    });
    for (const b of $$(".q-del")) b.addEventListener("click", () => {
      last = b.closest("tr");
      last.hidden = true;
      $("#undo span").textContent = K.raw([`حُذف: ${goodsAsked[last.dataset.id].name[0]}`, `Removed: ${goodsAsked[last.dataset.id].name[1]}`]);
      $("#undo").hidden = false;
      $("#undo button").focus();
      total();
    });
    $("#undo button").addEventListener("click", () => {
      last.hidden = false;
      $("#undo").hidden = true;
      $(".q-del", last).focus();
      total();
    });
    total();
  };

  const PAGES = {
    v030: { title: SUPPLIERS, height: 1504, current: 3, body: () => K.directory(directory) },
    v031: { title: STORE, height: 1686, current: 3, cls: "p-profile", body: profile },
    v032: { title: ASK, height: 1273, settings: 1, cls: "p-quote", body: quote, ready: quoteReady },
  };
  const page = PAGES[K.query.get("frame")] || PAGES.v030;
  K.show({ ...page, body: page.body() });
})();
