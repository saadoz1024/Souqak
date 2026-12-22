/* Slice A, the shop: W001-W010, W022-W035 and the website header. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const t = demo.t;
  const $ = (selector) => document.querySelector(selector);
  const setText = (selector, text) => { const element = $(selector); if (element) element.textContent = text; };

  /* Frames that carry the website header. */
  const HEADER = ["W001", "W002", "W003", "W004", "W005", "W006", "W007", "W008", "W009", "W010", "W022", "W024", "W025", "W027", "W029", "W030", "W031", "W032", "W033", "W034", "W038", "W051"];
  /* Some frames open with a box or panel over the header; it works once the person has closed it. */
  const uncover = () => {
    for (const box of document.querySelectorAll("dialog[open]")) box.close();
    if (document.querySelector("#language-panel:not([hidden]), #account-panel:not([hidden]), #cart-panel:not([hidden]), #notice-panel:not([hidden])")) document.body.click();
  };
  const PRODUCT = ["W022", "W024", "W025", "W027", "W029", "W030"];
  const SEARCH = ["W005", "W006", "W007"];
  const except = (list, ...out) => list.filter((frame) => !out.includes(frame));

  /* Basket */
  const count = () => (demo.read().basket || []).reduce((sum, item) => sum + (item.qty || 1), 0);
  const cartFrame = () => (count() ? "W036" : "W008");
  const paint = () => {
    const cart = $('.store-header [data-label="cart"]');
    if (!cart) return;
    const badge = cart.querySelector(".badge");
    if (badge) badge.textContent = String(count());
    cart.setAttribute("aria-label", t("السلة، ", "Cart, ") + count());
  };
  let timer;
  const say = (text) => {
    let note = $("#demo-note");
    if (!note) {
      note = document.createElement("p");
      note.id = "demo-note";
      note.setAttribute("role", "status");
      Object.assign(note.style, { position: "fixed", insetInline: "16px", bottom: "72px", width: "fit-content", maxWidth: "calc(100vw - 32px)", margin: "0 auto", padding: "10px 20px", borderRadius: "12px", background: "#161524", color: "#fff", font: "14px/21px 'Readex Pro', sans-serif", textAlign: "center", zIndex: "2147482000", pointerEvents: "none" });
      document.body.append(note);
    }
    note.textContent = text;
    note.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { note.hidden = true; }, 3000);
  };
  const add = (id, qty = 1) => {
    const basket = (demo.read().basket || []).map((item) => ({ ...item }));
    const found = basket.find((item) => item.id === id);
    if (found) found.qty += qty;
    else basket.push({ id, qty });
    demo.save({ basket });
    paint();
  };
  const addCard = (button) => {
    const picture = button.closest(".card")?.querySelector(".card-art .art, .shot .ph");
    add(picture ? picture.classList[1] : "item");
    say(t("أُضيف إلى السلة", "Added to the basket"));
  };
  const favourite = (button) => {
    const on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));
    const heart = button.querySelector("svg");
    if (heart) { heart.style.fill = on ? "#5b2fd0" : ""; heart.style.stroke = on ? "#5b2fd0" : ""; }
  };
  const quantity = () => Number($(".stepper span")?.textContent) || 1;

  /* Search. The sample catalogue knows these words; anything else has no results. */
  const KNOWN = /apple|mac|iphone|phone|laptop|watch|airpods|headphone|bag|shirt|hoodie|jacket|shoe|dress|charger|adidas|jeans|coat|sweat|trouser|أبل|ابل|ماك|آيفون|ايفون|هاتف|لابتوب|ساعة|سماع|حقيب|قميص|هودي|جاكيت|سترة|حذاء|فستان|شاحن|أديداس|أديباس|جينز|معطف|سويت|سروال|سراويل|تي شيرت/i;
  const search = (words) => {
    const query = words.trim();
    if (!query) return;
    demo.save({ query, searched: true });
    demo.go(KNOWN.test(query) ? "W031" : "W032");
  };
  const searchBox = (frame) => {
    const input = $(".search-field input");
    if (!input) return;
    input.readOnly = false;
    if (frame === "W006") input.value = demo.read().query || "";
    input.focus({ preventScroll: true });
    let wait;
    input.addEventListener("input", () => {
      clearTimeout(wait);
      const query = input.value.trim();
      demo.save({ query });
      if (query && demo.frame !== "W006") wait = setTimeout(() => demo.go("W006"), 900);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      clearTimeout(wait);
      search(input.value);
    });
    /* The history and trending words open the results, so the old notes no longer hold. */
    const note = $("#panel-note");
    if (note) {
      note.textContent = t("المتجر المقترح غير متاح في العرض.", "The suggested store is not available in this demo.");
      note.hidden = frame === "W005";
    }
  };

  /* Words on the pages that the demo makes untrue, and the header of every page that has one. */
  const header = () => {
    if (!$(".store-header")) return;
    setText("#header-note", t("روابط المتجر أعلى الصفحة غير متاحة في العرض.", "The store links at the top are not available in this demo."));
    paint();
  };
  addEventListener("load", header, { once: true });
  addEventListener("pageshow", (event) => { if (event.persisted) paint(); });

  /* The sample laptop, shown where a placeholder page names another product. */
  const MACBOOK = () => t("ماك بوك إير 13 بوصة من آبل بشريحة M4، 256 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 256 GB");

  const word = (...patterns) => patterns;
  const tab = (from, to, name, ar, en) => ({ from: from.filter((frame) => frame !== "W027"), setup: [uncover], on: `#tab-${name}`, to, name: `tab ${name} ${ar} ${en}` });

  demo.routes({
    rules: [
      /* Header */
      { setup: [uncover], from: HEADER, not: "W001", on: ".store-header .logo", to: "W001" },
      { setup: [uncover], from: HEADER, on: ".store-header #language", to: "W010" },
      { setup: [uncover], from: HEADER, not: "W003", on: ".store-header .category", to: "W003" },
      { setup: [uncover], from: "W003", on: ".store-header .category", back: true, to: "W001" },
      { setup: [uncover], from: except(HEADER, ...SEARCH, "W031", "W032"), on: ".store-header .search-field", to: () => (demo.read().searched ? "W007" : "W005") },
      { setup: [uncover], from: HEADER, not: "W008", on: '.store-header [data-label="cart"]', to: cartFrame },
      { setup: [uncover], from: "W008", on: '.store-header [data-label="cart"]', back: true, to: "W001" },
      { setup: [uncover], from: HEADER, not: "W009", on: ".store-header #bell-button", to: "W009" },
      { setup: [uncover], from: "W009", on: ".store-header #bell-button", back: true, to: "W001" },
      { setup: [uncover], from: HEADER, not: "W002", on: ".store-header #profile-button", to: () => (demo.read().signedIn === false ? "W011" : "W002") },
      { setup: [uncover], from: "W002", on: ".store-header #profile-button", back: true, to: "W001" },

      /* After a search, the box shows the history; after one with no results, suggestions for what was typed. */
      { setup: [uncover], from: "W031", on: ".store-header .search-field", to: "W007" },
      { setup: [uncover], from: "W032", on: ".store-header .search-field", to: "W006" },

      /* Overlays */
      { from: "W002", on: "#account-panel .choice", text: word("حسابي", "My account"), to: "W045" },
      { from: "W002", on: "#account-panel .choice", text: word(/^طلباتي/, /^My orders/), to: "W046" },
      { from: "W002", on: "#account-panel .choice", text: word("طريقة الدفع", "Payment method"), to: "W049" },
      { from: "W002", on: "#account-panel .choice", text: word("المساعدة والدعم", "Help and support"), to: "W051" },
      { from: "W002", on: "#account-panel .choice", text: word("تسجيل الخروج", "Sign out"), to: "W004" },
      { from: "W003", on: "#browse-panel .close", back: true, to: "W001" },
      { from: "W003", on: '#browse-panel [data-name]', text: word("تفاح", "Apple"), to: "W033" },
      { from: "W003", on: '#browse-panel [data-name]', text: word("Smartphones"), to: "W034" },
      { from: "W004", on: "#confirm-yes", run: () => { demo.save({ signedIn: false }); }, to: "W011" },
      { from: "W004", on: "#confirm-stay", back: true, to: "W001" },
      { from: "W008", on: "#cart-panel .close, #cart-panel .keep", back: true, to: "W001" },
      { from: "W009", on: "#notice-close", back: true, to: "W001" },

      /* Search */
      { from: "W007", on: "#search-panel .history .row .label", text: ["كعب عالي", "High heels"], run: (element) => { demo.save({ query: demo.label(element), searched: true }); }, to: "W032" },
      { from: SEARCH, on: "#search-panel .chips li, #search-panel .products .row, #search-panel .history .row .label", run: (element) => { demo.save({ query: demo.label(element), searched: true }); }, to: "W031" },
      { from: "W007", on: "#search-panel .row-action", run: (button) => { button.closest("li").remove(); return false; } },

      /* Home */
      { from: "W001", on: ".stores-buttons .solid", to: "V001" },
      { from: "W001", on: ".store-grid .store:first-child .browse", to: "W033" },
      { from: "W001", on: ".banner-button", to: "W034" },
      { from: "W001", on: ".categories .view-all", to: "W003" },
      { from: "W001", on: ".category-grid .electronics", to: "W003" },
      { from: "W001", on: ".card .add", run: (button) => { addCard(button); return false; } },
      { from: "W001", on: ".card .fav", run: (button) => { favourite(button); return false; } },

      /* Product */
      tab(["W024", "W025", "W027", "W029", "W030"], "W022", "about", "حول", "About"),
      tab(except(PRODUCT, "W024", "W029"), "W024", "reviews", "المراجعات", "Reviews"),
      tab(except(PRODUCT, "W025"), "W025", "warnings", "تحذيرات", "Warnings"),
      tab(PRODUCT, "W023", "specs", "المواصفات", "Specifications"),
      tab(PRODUCT, "W026", "compare", "قارن", "Compare"),
      { from: except(PRODUCT, "W027", "W030"), on: "#expand", to: "W027" },
      { from: "W027", on: ".viewer-close", back: true, to: "W022" },
      { from: ["W022", "W024", "W025"], on: "#save", to: "W029" },
      { from: ["W022", "W024", "W025", "W029"], on: "#share", to: "W030" },
      { from: "W030", on: "#share-close", back: true, to: "W022" },
      { from: except(PRODUCT, "W027", "W030"), on: ".stepper .step", run: (button) => {
        const value = button.closest(".stepper").querySelector("span");
        const more = button === button.parentElement.lastElementChild;
        value.textContent = String(Math.min(120, Math.max(1, Number(value.textContent) + (more ? 1 : -1))));
        return false;
      } },
      { from: except(PRODUCT, "W027", "W030"), on: ".summary .choice", run: (button) => {
        for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
        return false;
      } },
      { from: except(PRODUCT, "W027", "W030"), on: ".add-basket", run: () => { add("macbook", quantity()); }, to: "W028" },
      { from: except(PRODUCT, "W027", "W030"), on: ".buy-now", run: () => { add("macbook", quantity()); }, to: "W039" },
      { from: except(PRODUCT, "W027", "W030"), on: ".shop .browse", to: "W033" },
      { from: except(PRODUCT, "W027", "W030"), on: ".similar .add", run: (button) => { addCard(button); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".similar .fav", run: (button) => { favourite(button); return false; } },

      /* Specifications and comparison */
      { from: ["W023", "W026"], on: "#sections li, #sections button", text: word("حول", "About"), to: "W022" },
      { from: "W026", on: "#sections li, #sections button", text: word("المواصفات", "Specifications"), to: "W023" },
      { from: "W023", on: "#sections li, #sections button", text: word("قارن", "Compare"), to: "W026" },
      { from: ["W023", "W026"], on: "#sections li, #sections button", text: word("المراجعات", "Reviews"), to: "W024" },
      { from: ["W023", "W026"], on: "#sections li, #sections button", text: word("تحذيرات", "Warnings"), to: "W025" },

      /* Basket feedback */
      { from: "W028", on: "button", text: word("اذهب إلى السلة", "Go to Cart"), to: "W036" },
      { from: "W028", on: "button", text: word("تابع الاستكشاف", "Continue exploring", "إغلاق المعاينة", "Close preview"), back: true, to: "W022" },
      { from: "W028", on: ".storefront button", text: word("السلة", "Cart"), setup: [() => $("dialog")?.close()], to: cartFrame },
      { from: "W028", on: ".storefront .search", widths: [700, 9999], setup: [() => $("dialog")?.close()], to: () => (demo.read().searched ? "W007" : "W005") },
      { from: "W028", on: ".storefront .wordmark", setup: [() => $("dialog")?.close()], to: "W001" },
      { from: "W028", on: "main .actions button", text: word("اشتر الآن", "Buy now"), setup: [() => $("dialog")?.close()], to: "W039" },
      /* The page would translate itself and leave the demo in the old language. walk.mjs cannot follow a language change. */
      { from: "W028", on: "button.language", widths: [0, 0], run: () => { demo.go("W028", demo.lang === "ar" ? "en" : "ar"); return false; } },

      /* Results */
      { from: ["W031", "W033", "W034"], on: ".card .add", run: (button) => { addCard(button); return false; } },
      { from: "W031", on: "[data-demo-product]", to: "W022" },
      { from: "W032", on: ".home-button", to: "W001" },
      { from: "W032", on: "main .all", to: "W003" },

      /* Store */
      { from: "W033", on: '.explore[aria-labelledby$="cat-c1"]', to: "W022" },
      { from: "W033", on: '.explore[aria-labelledby$="cat-c4"]', to: "W034" },
      { from: "W033", on: ".store-actions button", text: word("المتجر غير المتصل بالإنترنت", "Offline store"), to: "W035" },
      { from: "W034", on: '.collection nav a', to: "W033" },
      { from: "W034", on: ".collection nav span:first-child", to: "W001" },
      { from: "W035", on: "dialog .close", back: true, to: "W033" },
    ],
    open: {
      W002: ["#profile-button"],
      W005: [".search-field"],
      W006: [".search-field"],
      W007: [".search-field"],
      W009: ["#bell-button"],
      W035: ["#open"],
    },
    enter: {
      W003: () => setText("#browse-note", t("تفتح في العرض علامة «تفاح» وقسم Smartphones فقط.", "Only Apple and Smartphones open in this demo.")),
      W005: () => searchBox("W005"),
      W006: () => searchBox("W006"),
      W007: () => searchBox("W007"),
      /* Choosing a language returns to the page the person came from. */
      W010: () => {
        const from = demo.read().from;
        const back = from && from !== "W010" ? from : "W001";
        for (const lang of ["ar", "en"]) {
          const row = $(`#pick-list a[href="?lang=${lang}"]`);
          if (row) row.href = demo.address(back, lang);
        }
      },
      W028: () => {
        setText("#product", MACBOOK());
        setText("#summary-product", MACBOOK());
        for (const price of document.querySelectorAll(".price bdi")) price.textContent = "$849.99";
        setText(".detail-line", t("256 جيجابايت · متوفر", "256 GB · In stock"));
        const items = (demo.read().basket || []).find((item) => item.id === "macbook")?.qty || 1;
        setText(".summary .price span", t(`· الكمية ${items}`, `· Quantity ${items}`));
        for (const note of document.querySelectorAll(".details > p:last-child, #preview-note")) note.hidden = true;
        const preview = $("#preview");
        if (preview) preview.hidden = true;
      },
      /* The first result is the sample laptop, so a search leads to a product. */
      W031: () => {
        const query = demo.read().query;
        if (query) setText(".count b", `"${query}"`);
        const card = $(".cards .card");
        if (!card) return;
        const title = card.querySelector("h3");
        title.textContent = MACBOOK();
        title.setAttribute("data-demo-product", "");
        for (const price of card.querySelectorAll(".buy bdi span")) price.textContent = "849.99 USD";
        const picture = card.querySelector(".card-art .art");
        if (picture) picture.classList.replace(picture.classList[1], "o-food");
        picture?.setAttribute("data-demo-product", "");
      },
      W032: () => {
        const query = demo.read().query;
        if (query) setText("main.empty h1", t(`لا توجد نتائج لـ "${query}"`, `No results for "${query}"`));
        setText("#why", "");
      },
      W033: () => setText("#why-cats", t("تفتح في العرض ماك بوك وآيفون فقط.", "Only MacBook and iPhone open in this demo.")),
    },
  });
})();
