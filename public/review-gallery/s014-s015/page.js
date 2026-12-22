// S014 factory list and S015 factory profile, on the shared bodies. Sample data only.
"use strict";
{
  const K = Kit;
  const frame = (Frame.params.get("frame") || "").toLowerCase() === "s015" ? "s015" : "s014";
  const to = (path, code) => `${path}index.html?frame=${code}&amp;lang=${Frame.lang}`;
  const request = to("../s016-s018/", "s016");
  const store = (n) => [`مصنع تجريبي ${n}`, `Sample factory ${n}`];
  const facts = (days, least, rate) => [[["مدة الإنتاج:", "Production time:"], { b: [`${days} يوم`, `${days} days`] }], ["MOQ:", { b: `${least}` }], ...(rate ? [[{ star: 1 }, { b: rate }, ["التقييم", "Rating"]]] : [])];
  const choices = (all, list) => [all, ...list];

  const list = () => K.directory({
    title: ["المصانع", "Factories"],
    sub: ["ابحث عن أفضل المصانع واطلب تصنيع منتجاتك حسب احتياجاتك", "Find the best factories and have your products made the way you need"],
    action: { text: ["طلب تصنيع", "Request manufacturing"], icon: "square-plus", href: request },
    filters: {
      search: ["ابحث عن مصنع ...", "Search for a factory ..."],
      picks: [
        { key: "cat", label: ["التصنيف:", "Category:"], options: choices({ value: "", text: ["الكل", "All"] }, [{ value: "clothes", text: ["ملابس", "Clothing"] }, { value: "bags", text: ["حقائب", "Bags"] }, { value: "furniture", text: ["أثاث", "Furniture"] }]) },
        { key: "price", label: ["نطاق الأدنى:", "Minimum:"], options: choices({ value: "", text: ["أي سعر", "Any price"] }, [{ value: "low", text: ["أقل من 100", "Under 100"] }, { value: "high", text: ["100 أو أكثر", "100 or more"] }]) },
      ],
      more: { checks: [{ key: "ok", text: ["موثّق", "Verified"] }, { key: "top", text: ["التقييم 4.4 أو أعلى", "Rated 4.4 or higher"] }] },
    },
    count: ["512 منتج", "512 products"],
    cards: ["clothes", "bags", "furniture", "clothes", "clothes", "bags", "furniture", "clothes", "bags"].map((cat, i) => ({
      name: store(i + 1), tone: "dark", place: ["الإمارات", "United Arab Emirates"], facts: facts(20, 54, "4.4"),
      action: { text: ["عرض المصنع", "View factory"], icon: "eye", href: to("", "s015") },
      tags: { cat, price: i % 3 ? "low" : "high", rate: 4.4, ok: 1, top: 1 },
    })),
  });

  const profile = () => K.profile({
    back: { title: ["تفاصيل المصنع", "Factory details"], href: to("", "s014"), label: ["العودة إلى المصانع", "Back to factories"] },
    hero: {
      name: store(1), level: "h2", tone: "dark", place: ["المملكة العربية السعودية - جدة", "Saudi Arabia - Jeddah"],
      facts: [...facts(20, 54, "4.8"), [["خبرة منذ 3 سنوات", "3 years of experience"]]],
      actions: [{ main: 1, text: ["طلب تصنيع", "Request manufacturing"], icon: "square-plus", href: request }, { text: ["مراسلة المصنع", "Message the factory"], icon: "message-circle-more", href: `../s008/index.html?lang=${Frame.lang}` }],
    },
    sections: [
      K.strip(["الأعمال السابقة", "Past work"], "", [["تي شيرتات", "T-shirts"], ["قمصان قطنية", "Cotton shirts"], ["قمصان مطبوعة", "Printed shirts"], ["قمصان بولو", "Polo shirts"], ["قمصان بأكمام طويلة", "Long-sleeved shirts"]]),
      K.rowHead(["المنتجات القابلة للتصنيع", "Products it can make"], ""),
      K.goods([["عطور", "Perfumes", "slim"], ["سماعات أير بودز", "AirPods earphones", "wide"], ["كراسي", "Chairs", ""], ["ملابس", "Clothes", ""]].map(([ar, en, pic]) => ({ name: [ar, en], pic, facts: facts(20, 54) })), { empty: false }),
      K.rowHead(["المراجعات", "Reviews"], ""), K.blanks(3, 200),
      K.rowHead(["الشهادات", "Certificates"], ""), K.blanks(5, 150),
    ],
  });

  Frame.page({
    menu: "supplier",
    current: "factories",
    height: frame === "s014" ? 1504 : 1574,
    title: frame === "s014" ? { ar: "المصانع", en: "Factories" } : { ar: "تفاصيل المصنع", en: "Factory details" },
    body: frame === "s014" ? list() : profile(),
  });

  // "View all" leads nowhere in the design, so it is really unavailable, with one reason per page.
  if (frame === "s015") {
    const text = Frame.lang === "ar" ? ["عرض الكل", "القوائم الكاملة غير متاحة في المعاينة."] : ["View all", "The full lists are unavailable in this preview."];
    document.querySelectorAll(".rowhead").forEach((row, i) => {
      if (!i) row.insertAdjacentHTML("beforeend", `<p class="vf-note" id="all-note">${text[1]}</p>`);
      row.insertAdjacentHTML("beforeend", `<button type="button" class="all" disabled aria-describedby="all-note">${text[0]}<span class="sr"> ${row.querySelector("h2").textContent}</span>${K.icon("chevron-right", 16)}</button>`);
    });
  }
  K.wire();
}
