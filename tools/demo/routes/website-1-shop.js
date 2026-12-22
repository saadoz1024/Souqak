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

  /* ---------- Sample catalogue ----------
     A product is known by its id alone, so it reads the same in both languages and on every page. */
  const lang = demo.lang;
  const pick = (pair) => pair[lang === "en" ? 1 : 0];
  const node = (tag, text, parent, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    if (parent) parent.append(element);
    return element;
  };
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  /* id: [Arabic, English, price, old price, rating, sold, brand, store, how the drawn card is recognised, extra words to search] */
  const ITEMS = {
    macbook: ["ماك بوك إير 13 بوصة من آبل بشريحة M4، 256 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 256 GB", 849.99, 896.25, 4.5, 3171, "apple", "apple", /ماك بوك|MacBook/i, "laptop لابتوب حاسوب apple أبل آبل 16GB Apple M4 13\" macOS silver فضي"],
    s23: ["هاتف ذكي سامسونج جالكسي S23، ذاكرة 256 جيجابايت", "Samsung Galaxy S23 smartphone, 256GB", 2799, 0, 4.7, 2100, "samsung", "market", /S23/, "phone هاتف electronics"],
    aldo: ["حقيبة يد جلدية فاخرة من ألدو، لون أسود", "Aldo premium leather handbag, black", 349, 0, 4.7, 2100, "aldo", "bags", /ألدو|Aldo/i, "bag حقيبة أسود black"],
    buds: ["سماعات أذن لاسلكية من سوني، عازلة للضوضاء", "Sony wireless noise-cancelling earphones", 599, 0, 4.7, 2100, "sony", "market", /من سوني|Sony wireless/i, "headphone airpods سماعة electronics"],
    dress: ["فستان سهرة أنيق من تصميم تجريبي، مقاس M", "Elegant evening dress, sample design, size M", 249, 0, 4.7, 2100, "", "bags", /فستان سهرة أنيق من تصميم|dress(, sample| by Rima)/i, "dress فستان"],
    watchse: ["ساعة ذكية أبل ووتش SE، شاشة Retina", "Apple Watch SE smartwatch, Retina display", 1099, 0, 4.8, 1500, "apple", "apple", /ووتش SE|Watch SE/i, "watch ساعة electronics apple"],
    anker: ["سماعات أذن لاسلكية أنكر، تصميم مريح", "Anker wireless earphones, comfortable design", 599, 0, 4.5, 800, "anker", "market", /أنكر|Anker/i, "headphone سماعة"],
    canon: ["كاميرا كانون EOS 90D، عدسة 18-55 ملم", "Canon EOS 90D camera with 18-55 mm lens", 3299, 0, 4.9, 700, "canon", "market", /EOS 90D/i, "camera كاميرا"],
    dell: ["جهاز لابتوب ديل XPS 13، معالج i7، 16 جيجابايت", "Dell XPS 13 laptop, i7 processor, 16GB", 5499, 0, 4.4, 400, "dell", "market", /XPS 13/i, "laptop لابتوب 16GB Intel Core i7 13\""],
    tv: ["جهاز تلفاز OLED سوني، دقة 4K، شاشة 55 بوصة", "Sony OLED TV, 4K, 55 inch", 3999, 0, 4.6, 300, "sony", "market", /OLED TV|تلفاز OLED/i, "tv تلفاز"],
    cat: ["غذاء قطط بالغ بنكهة الدجاج والخضار، كيس 1.43 كجم", "Adult cat food, chicken and vegetables, 1.43 kg bag", 189, 0, 4.7, 1500, "", "market", /غذاء قطط|cat food/i, "food طعام"],
    headset: ["سماعات رأس لاسلكية بتقنية إلغاء الضوضاء", "Wireless noise-cancelling headphones", 299, 0, 4.8, 2500, "", "market", /سماعات رأس|cancelling headphones/i, "headphone سماعة"],
    handbag: ["حقيبة يد جلدية فاخرة للنساء، تصميم عصري", "Premium leather handbag for women", 350, 0, 4.5, 3000, "", "bags", /حقيبة يد جلدية فاخرة للنساء|handbag for women/i, "bag حقيبة"],
    shoes: ["حذاء رياضي مريح للرجال", "Comfortable sports shoes for men", 280, 0, 4.7, 2800, "", "market", /حذاء رياضي|sports shoes/i, "shoe حذاء adidas أديداس أديباس"],
    amoled: ["هاتف ذكي بشاشة AMOLED وذاكرة كبيرة", "Smartphone with AMOLED screen and large memory", 950, 0, 4.9, 2200, "xiaomi", "market", /AMOLED/, "phone هاتف"],
    gown: ["فستان سهرة أنيق للنساء، قماش فاخر", "Elegant evening dress for women", 420, 0, 4.6, 1100, "", "bags", /فستان سهرة أنيق للنساء|dress for women/i, "dress فستان"],
    smart: ["ساعة ذكية بشاشة لمس لمتابعة اللياقة", "Smart watch with touch screen", 320, 0, 4.7, 1600, "xiaomi", "market", /بشاشة لمس|with touch screen/i, "watch ساعة"],
    shirt: ["قميص قطني مريح للرجال", "Comfortable cotton shirt for men", 150, 0, 4.7, 1500, "", "market", /قميص قطني|cotton shirt/i, "shirt قميص"],
    charger: ["شاحن لاسلكي سريع للهواتف الذكية", "Fast wireless charger for smartphones", 99, 0, 4.7, 1800, "", "market", /شاحن لاسلكي|wireless charger/i, "charger شاحن"],
  };
  const DISCOUNT = { s23: 25, buds: 25, watchse: 25, canon: 10, dell: 15, cat: 20, handbag: 20, smart: 20, charger: 20, tv: 30, anker: 15 };
  const BRANDS = { apple: ["أبل", "Apple"], samsung: ["سامسونج", "Samsung"], sony: ["سوني", "Sony"], dell: ["Dell", "Dell"], xiaomi: ["شاومي", "Xiaomi"], canon: ["كانون", "Canon"], anker: ["أنكر", "Anker"], aldo: ["ألدو", "Aldo"] };
  const STORES = {
    apple: ["المتجر الرسمي لأبل", "Official Apple store"],
    market: ["متجر سوقك", "Souqak Market"],
    furniture: ["متجر أثاث السلطان", "Al Sultan Furniture"],
    bags: ["متجر حقائب زارا", "Zara Bags store"],
  };
  const make = (id) => {
    if (ITEMS[id]) {
      const [ar, en, price, was, rating, sold, brand, store, , words] = ITEMS[id];
      const off = DISCOUNT[id] || (was ? Math.round((1 - price / was) * 100) : 0);
      return { id, name: [ar, en], price, was: off ? was || Math.round(price / (1 - off / 100)) : 0, off, rating, sold, brand, store, words, usd: id === "macbook" };
    }
    /* A sample item of a topic that has no drawn product: g|Arabic|English|number|store */
    const [kind, ar, en, n, store = "market"] = String(id).split("|");
    if (kind !== "g") return make("macbook");
    const seed = [...`${en}${n}`].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
    const price = 30 + (seed % 90) * 10;
    const off = seed % 3 ? 0 : 20;
    return { id, name: [`${ar}، منتج تجريبي ${n}`, `${en}, sample item ${n}`], price, was: off ? Math.round(price * 1.25) : 0, off, rating: 4 + (seed % 10) / 10, sold: 100 + (seed % 900), brand: "", store, words: `${ar} ${en}`, usd: false };
  };
  const samples = (ar, en, count = 6, store = "market") => Array.from({ length: count }, (_, i) => `g|${ar}|${en}|${i + 1}|${store}`);
  const riyals = (product, amount) => (product.usd ? Math.round(amount * 375) / 100 : amount);
  const sar = (amount) => (lang === "en" ? `SAR ${amount.toFixed(2)}` : `${amount.toFixed(2)} ر.س`);
  const priceText = (product, amount = product.price) => (product.usd ? `$${amount.toFixed(2)}` : sar(amount));

  /* Which product a drawn or written card shows. */
  const identify = (card) => {
    if (!card) return "macbook";
    if (card.dataset.product) return card.dataset.product;
    const name = card.querySelector("h3")?.textContent || "";
    return Object.keys(ITEMS).find((id) => ITEMS[id][8].test(name)) || samples(name.trim(), name.trim(), 1)[0];
  };
  /* The product of this page. Each history entry remembers its own, so that Back shows what was there. */
  const remembered = (key, fallback) => {
    const value = history.state?.[key] ?? demo.read()[key] ?? fallback;
    history.replaceState({ ...history.state, [key]: value }, "");
    demo.save({ [key]: value });
    return value;
  };
  const current = () => make(demo.read().product || "macbook");
  const openProduct = (card) => demo.save({ product: identify(card) });

  /* ---------- Basket and favourites ---------- */
  const items = () => demo.read().basket || [];
  const count = () => items().reduce((sum, item) => sum + (item.qty || 1), 0);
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
    let note = $("#demo-toast");
    if (!note) {
      note = node("p");
      note.id = "demo-toast";
      note.setAttribute("role", "status");
      Object.assign(note.style, { position: "fixed", insetInline: "16px", bottom: "72px", width: "fit-content", maxWidth: "calc(100vw - 32px)", margin: "0 auto", padding: "10px 20px", borderRadius: "12px", background: "#161524", color: "#fff", font: "14px/21px 'Readex Pro', sans-serif", textAlign: "center", zIndex: "2147482000", pointerEvents: "none" });
    }
    /* A modal box hides everything behind it, so the message goes inside it. */
    (all("dialog[open]").pop() || document.body).append(note);
    note.textContent = text;
    note.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { note.hidden = true; }, 3500);
  };
  const add = (id, qty = 1) => {
    const basket = items().map((item) => ({ ...item }));
    const found = basket.find((item) => item.id === id);
    if (found) found.qty += qty;
    else basket.push({ id, qty });
    demo.save({ basket });
    paint();
  };
  const addCard = (button) => {
    add(identify(button.closest(".card")));
    say(t("أُضيف إلى السلة", "Added to the basket"));
  };
  const showHeart = (button, on) => {
    button.setAttribute("aria-pressed", String(on));
    const heart = button.querySelector("svg");
    if (heart) { heart.style.fill = on ? "#5b2fd0" : ""; heart.style.stroke = on ? "#5b2fd0" : ""; }
  };
  const favourite = (button) => {
    const id = identify(button.closest(".card"));
    const wish = new Set(demo.read().wish || []);
    const on = button.getAttribute("aria-pressed") !== "true";
    if (on) wish.add(id); else wish.delete(id);
    demo.save({ wish: [...wish] });
    showHeart(button, on);
  };
  const quantity = () => Number($(".stepper span")?.textContent) || 1;

  /* ---------- Cards ---------- */
  /* Drawn cards word the same product differently. They say what the product page and basket say. */
  const agree = (card, heading) => {
    const id = card.dataset.product;
    if (!ITEMS[id] || id === "macbook") return;
    const product = make(id);
    heading.textContent = pick(product.name);
    const was = card.querySelector(".prices s, .was");
    if (was) {
      was.hidden = !product.was;
      const amount = was.querySelector("bdi");
      if (was.matches(".was")) amount.textContent = product.was ? priceText(product, product.was) : "";
      else if (product.was) was.replaceChildren(amount, ` ${product.was.toFixed(2)}`);
    }
    const sale = card.querySelector(".sale");
    if (sale) {
      sale.hidden = !product.off;
      sale.style.display = product.off ? "" : "none";
      setTextIn(sale, "span", t(`خصم ${product.off}%`, `${product.off}% off`));
    }
  };
  const setTextIn = (root, selector, text) => { const element = root.querySelector(selector); if (element) element.textContent = text; };
  /* The product name of a card becomes a link; the picture box is left exactly as it is. */
  const linkCards = (root = document) => {
    const wished = new Set(demo.read().wish || []);
    for (const card of all(".card", root)) {
      const heading = card.querySelector("h3");
      card.dataset.product = identify(card);
      const heart = card.querySelector(".like, .fav");
      if (heart && wished.has(identify(card))) showHeart(heart, true);
      if (heart) { heart.disabled = false; heart.removeAttribute("aria-describedby"); }
      if (!heading || heading.querySelector("a.demo-product")) continue;
      agree(card, heading);
      const link = document.createElement("a");
      link.className = "demo-product";
      link.href = demo.address("W022");
      link.append(...heading.childNodes);
      Object.assign(link.style, { color: "inherit", textDecoration: "none", display: "block" });
      heading.append(link);
      const picture = card.querySelector(".card-art .art, .shot .ph");
      if (picture) picture.style.cursor = "pointer";
    }
  };

  /* ---------- Boxes of the demo: information, stores, favourites, chat, sharing ---------- */
  const box = (title, fill) => {
    $("#demo-box")?.remove();
    const dialog = node("dialog", "", document.body);
    dialog.id = "demo-box";
    dialog.setAttribute("aria-label", title);
    Object.assign(dialog.style, { boxSizing: "border-box", width: "min(440px, calc(100vw - 32px))", maxHeight: "calc(100dvh - 32px)", overflow: "auto", margin: "auto", padding: "24px", border: "0", borderRadius: "16px", background: "#fff", color: "#161524", font: "14px/22px 'Readex Pro', sans-serif", textAlign: "start" });
    const heading = node("h2", title, dialog);
    Object.assign(heading.style, { margin: "0 0 12px", fontSize: "20px", lineHeight: "30px" });
    fill(dialog);
    const close = button(dialog, t("إغلاق", "Close"), () => dialog.close(), true);
    close.style.marginBlockStart = "16px";
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    return dialog;
  };
  const button = (parent, text, action, quiet) => {
    const element = node("button", text, parent);
    element.type = "button";
    Object.assign(element.style, { minHeight: "44px", padding: "0 16px", marginInlineEnd: "8px", marginBlockStart: "8px", border: "1px solid " + (quiet ? "#8a8996" : "#4b2fb8"), borderRadius: "12px", background: quiet ? "#fff" : "#4b2fb8", color: quiet ? "#161524" : "#fff", font: "inherit", cursor: "pointer" });
    element.addEventListener("click", action);
    return element;
  };
  const info = (title) => box(title, (dialog) => {
    node("p", t("هذه الصفحة ليست جزءًا من العرض التجريبي.", "This page is not part of the demo."), dialog);
  });
  const invest = (name) => box(t("استثمر في المتجر", "Invest in store"), (dialog) => {
    node("p", `${name}. ${t("لوحة المستثمر في العرض تعرض بيانات تجريبية.", "The investor dashboard of the demo shows sample data.")}`, dialog);
    button(dialog, t("فتح لوحة المستثمر", "Open the investor dashboard"), () => demo.go("I001"));
  });
  const openStore = (store) => {
    if (store === "apple") return demo.go("W033");
    const list = store === "furniture" ? samples("أثاث", "Furniture", 8, "furniture")
      : Object.keys(ITEMS).filter((id) => ITEMS[id][7] === store);
    demo.save({ coll: { title: STORES[store], ids: list.length ? list : samples(...STORES[store], 6, store), store } });
    demo.go("W034");
  };
  const allStores = () => box(t("جميع المتاجر", "All stores"), (dialog) => {
    node("p", t("متاجر تجريبية.", "Sample stores."), dialog);
    for (const [store, name] of Object.entries(STORES)) button(dialog, pick(name), () => openStore(store), true);
  });
  const wishlist = () => box(t("المفضلة", "Favourites"), (dialog) => {
    const ids = demo.read().wish || [];
    const list = ids.length ? ids : [demo.read().product || "macbook"];
    for (const id of list) {
      const product = make(id);
      button(dialog, `${pick(product.name)} · ${priceText(product)}`, () => { demo.save({ product: id }); demo.go("W022"); }, true);
    }
  });
  const chat = () => box(t("محادثة المتجر", "Store chat"), (dialog) => {
    const log = node("div", "", dialog);
    log.setAttribute("role", "log");
    node("p", t("محادثة تجريبية. لا يصل شيء إلى أي متجر.", "Sample chat. Nothing reaches any store."), log);
    const form = node("form", "", dialog);
    const label = node("label", t("رسالتك", "Your message"), form);
    const field = node("input", "", label);
    field.id = "demo-message";
    Object.assign(field.style, { display: "block", boxSizing: "border-box", width: "100%", minHeight: "44px", padding: "0 12px", border: "1px solid #8a8996", borderRadius: "12px", font: "inherit" });
    button(form, t("إرسال", "Send"), () => form.requestSubmit());
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const words = field.value.trim();
      if (!words) return field.focus();
      node("p", `${t("أنت", "You")}: ${words}`, log);
      node("p", t("رد تجريبي: لم تُرسل رسالتك إلى أحد.", "Sample reply: your message was not sent to anyone."), log);
      field.value = "";
      field.focus();
    });
  });
  const share = (title, address) => box(title, (dialog) => {
    const field = node("input", "", dialog);
    field.readOnly = true;
    field.dir = "ltr";
    field.value = address;
    field.setAttribute("aria-label", t("رابط تجريبي", "Sample link"));
    Object.assign(field.style, { boxSizing: "border-box", width: "100%", minHeight: "44px", padding: "0 12px", border: "1px solid #8a8996", borderRadius: "12px", font: "inherit" });
    button(dialog, t("نسخ الرابط", "Copy the link"), async () => {
      try { await navigator.clipboard.writeText(field.value); say(t("تم نسخ الرابط", "Link copied")); }
      catch { field.select(); say(t("حدّدنا الرابط، انسخه يدويًا", "Link selected, copy it by hand")); }
    });
  });
  const subscribe = (control) => {
    const field = control.closest(".subscribe, .news")?.querySelector("input");
    if (!field) return;
    if (/^\S+@\S+\.\S+$/.test(field.value.trim())) {
      field.value = "";
      field.removeAttribute("aria-invalid");
      say(t("تأكيد تجريبي: لم يُسجَّل أي بريد ولم يُرسل شيء.", "Sample confirmation: no address was stored and nothing was sent."));
    } else {
      field.setAttribute("aria-invalid", "true");
      field.focus();
      say(t("اكتب بريدًا إلكترونيًا صحيحًا.", "Enter a valid email address."));
    }
  };
  /* Arrows move the cards along by one, so they work at every width. */
  const turn = (arrow) => {
    const list = arrow.closest("section").querySelector("ul");
    const first = arrow === arrow.parentElement.firstElementChild;
    const faded = list.querySelector(":scope > .fade");
    faded?.classList.remove("fade");
    if (first) list.prepend(list.lastElementChild);
    else list.append(list.firstElementChild);
    if (faded) list.lastElementChild.classList.add("fade");
    list.scrollTo({ left: 0 });
  };
  const free = (selector) => {
    for (const control of all(selector)) {
      control.disabled = false;
      control.removeAttribute("aria-disabled");
      control.removeAttribute("aria-describedby");
    }
  };
  const hide = (selector) => all(selector).forEach((element) => { element.hidden = true; element.style.display = "none"; });

  /* ---------- Topics: what a category, brand or banner opens ---------- */
  const TOPICS = [
    ["الحلويات والتسالي", "Sweets and snacks"], ["الألبان", "Dairy"], ["أطعمة مجمدة", "Frozen food"], ["فواكه وخضروات", "Fruit and vegetables"],
    ["إلكترونيات", "Electronics", /electronics|phone|laptop|watch|headphone|camera|tv |charger/i], ["رعاية الطفل", "Child care"], ["الرعاية المنزلية", "Home care"],
    ["تي شيرت", "T-shirts"], ["قميص", "Shirts", /shirt/i], ["الكترونيات", "Electronics", /electronics|phone|laptop|watch|headphone|camera|tv |charger/i], ["حقيبة", "Bags", /bag /i],
    ["إكسسوارات", "Accessories", /charger|headphone/i], ["جاكيت", "Jackets"], ["فستان", "Dresses", /dress/i], ["سروال", "Trousers"],
    ["سامسونج", "Samsung", /samsung/i], ["إتش بي", "HP"], ["شاومي", "Xiaomi", /xiaomi/i], ["فوجي فيلم", "Fujifilm"], ["لينوفو", "Lenovo"], ["سوني", "Sony", /sony/i], ["Dell", "Dell", /dell/i], ["أسوس", "Asus"], ["كانون", "Canon", /canon/i],
    ["Cables", "Cables"], ["Power Banks", "Power Banks"], ["Chargers", "Chargers", /charger /i], ["Phone Cases", "Phone Cases"], ["Storage", "Storage"], ["Keyboards", "Keyboards"], ["Monitors", "Monitors"], ["Desktops", "Desktops"], ["Laptops", "Laptops", /laptop/i],
    ["Lenses", "Lenses"], ["Action Cam", "Action Cam"], ["Tripods", "Tripods"], ["Mirrorless", "Mirrorless"], ["DSLR", "DSLR", /camera/i], ["Gaming Chairs", "Gaming Chairs"], ["VR Gear", "VR Gear"], ["Headsets", "Headsets", /headphone/i], ["Controllers", "Controllers"], ["Consoles", "Consoles"],
    ["العطور", "Perfumes"], ["الساعات", "Watches", /watch /i],
  ];
  const haystack = (id) => { const p = make(id); return `${p.name[0]} ${p.name[1]} ${p.words} ${p.brand} `; };
  const topicList = ([ar, en, match]) => {
    const found = match ? Object.keys(ITEMS).filter((id) => match.test(haystack(id))) : [];
    return found.length ? found : samples(ar, en);
  };
  const results = (title, ids) => { demo.save({ search: { title, ids }, filters: {} }); };
  const topic = (words) => {
    const found = TOPICS.find(([ar, en]) => ar === words || en === words) || [words, words];
    results([found[0], found[1]], topicList(found));
  };
  /* The words of a search: the products that carry them, else sample items of those words. */
  const searchList = (query) => {
    const words = query.toLowerCase().split(/\s+/).filter((word) => word.length > 2);
    const found = Object.keys(ITEMS).filter((id) => words.some((word) => haystack(id).toLowerCase().includes(word)));
    return found.length ? found : samples(query, query);
  };
  const deals = () => results(["عروض اليوم", "Today's offers"], Object.keys(ITEMS).filter((id) => make(id).off));
  /* The general list of the results page: everything the sample catalogue holds. */
  const EVERYTHING = () => ({ title: ["جميع المنتجات", "All products"], ids: Object.keys(ITEMS) });
  const IPHONES = () => ({ title: ["مجموعة آيفون", "iPhone collection"], ids: samples("آيفون", "iPhone", 12, "apple"), store: "apple" });

  /* Search. The sample catalogue knows these words; anything else has no results. */
  const KNOWN = /apple|mac|iphone|phone|laptop|watch|airpods|headphone|bag|shirt|hoodie|jacket|shoe|dress|charger|adidas|jeans|coat|sweat|trouser|أبل|ابل|ماك|آيفون|ايفون|هاتف|لابتوب|ساعة|سماع|حقيب|قميص|هودي|جاكيت|سترة|حذاء|فستان|شاحن|أديداس|أديباس|جينز|معطف|سويت|سروال|سراويل|تي شيرت/i;
  const search = (words) => {
    const query = words.trim();
    if (!query) return;
    demo.save({ query, searched: true });
    if (KNOWN.test(query)) results([query, query], searchList(query));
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
    /* Everything in the box now opens something, so the old note no longer holds. */
    const note = $("#panel-note");
    if (note) {
      note.hidden = true;
    }
  };

  /* Words on the pages that the demo makes untrue, and the header of every page that has one. */
  const header = () => {
    if (!$(".store-header")) return;
    hide("#header-note");
    paint();
  };
  addEventListener("load", () => { header(); fillPage(); }, { once: true });
  addEventListener("pageshow", (event) => { if (event.persisted) paint(); });

  /* ---------- Product pages ---------- */
  const lines = (parent, ...texts) => { parent.replaceChildren(); for (const text of texts) node("p", text, parent); };
  const sampleLines = (product) => [
    t(`نص تجريبي عن ${product.name[0]}.`, `Sample text about ${product.name[1]}.`),
    t("يعرض هذا القسم شكل الصفحة فقط، ولا يصف منتجًا حقيقيًا.", "This section only shows the shape of the page. It does not describe a real product."),
  ];
  const productPage = () => {
    const product = current();
    /* Says which product the drawn page shows, so that a picture can be chosen for it. */
    const around = $(".summary")?.parentElement;
    if (around) around.dataset.product = product.id;
    const share = $("#share-url");
    if (share) share.value = `https://souqak.example/${product.id === "macbook" ? "macbook-2343" : "sample-product"}`;
    /* The MacBook stays as it is drawn. */
    if (product.id === "macbook") return;
    const name = pick(product.name);
    setText(".summary .title", name);
    $(".main-photo")?.setAttribute("aria-label", t(`صورة المنتج: ${name}`, `Product photo: ${name}`));
    setText(".summary .price strong bdi", priceText(product));
    setText(".summary .price s bdi", product.was ? priceText(product, product.was) : "");
    setText(".summary .rating bdi", String(product.rating));
    setText(".summary .rating .muted", t(`(${product.sold} مباعة)`, `(${product.sold} sold)`));
    setText(".media .discount", product.off ? t(`خصم ${product.off}%`, `${product.off}% off`) : "");
    if (!product.off) hide(".media .discount");
    hide(".media .color-label, .summary .options");
    const prose = $("#view-about .prose");
    if (prose) {
      lines(prose, ...sampleLines(product));
      for (let next = prose.nextElementSibling; next; next = next.nextElementSibling) { next.hidden = true; next.style.display = "none"; }
    }
    const facts = all(".insights .fact");
    if (facts.length) {
      setText(".insights .fact p", t("معلومات توصيل تجريبية.", "Sample delivery information."));
      const terms = $(".insights .terms");
      terms?.replaceChildren(node("li", t("شروط إرجاع تجريبية.", "Sample return terms.")), node("li", t("شروط ضمان تجريبية.", "Sample warranty terms.")));
    }
    setText(".shop h3 span", pick(STORES[product.store]));
    setText(".shop-about", t("وصف تجريبي للمتجر.", "Sample store description."));
    for (const words of all(".review .words")) words.textContent = t(`مراجعة تجريبية: ${product.name[0]} يطابق الوصف.`, `Sample review: ${product.name[1]} matches its description.`);
    hide(".review .chips");
    for (const text of all(".folds .fold-text")) lines(text, t("تنبيه تجريبي. لا يصف منتجًا حقيقيًا.", "Sample warning. It does not describe a real product."));
  };
  const sortReviews = (control) => {
    const list = $(".review-list");
    const byStars = control === control.parentElement.querySelector(".pick");
    const day = (item) => Number(item.querySelector(".who-line span").textContent.match(/\d+/)?.[0] || 0);
    const stars = (item) => Number(item.querySelector(".who-score bdi").textContent);
    const down = control.dataset.down !== "1";
    control.dataset.down = down ? "1" : "0";
    const value = byStars ? stars : day;
    list.append(...[...list.children].sort((a, b) => (down ? value(b) - value(a) : value(a) - value(b))));
    control.querySelector("span").textContent = byStars
      ? down ? t("نجمة التقييم: الأعلى", "Star rating: highest") : t("نجمة التقييم: الأقل", "Star rating: lowest")
      : down ? t("ترتيب حسب: الأحدث", "Sort by: Newest") : t("ترتيب حسب: الأقدم", "Sort by: Oldest");
  };
  /* W023: what the demo knows about the product, and no invented specification. */
  const specifications = () => {
    const groups = $("#groups");
    if (!groups) return;
    const product = current();
    const section = node("section");
    const heading = node("h2", t("المنتج", "Product"), section);
    heading.id = "group-1";
    const table = node("table", "", section);
    table.setAttribute("aria-labelledby", "group-1");
    const body = table.createTBody();
    for (const [label, value] of [
      [t("اسم المنتج", "Product name"), pick(product.name)],
      [t("السعر", "Price"), priceText(product)],
      [t("التقييم", "Rating"), String(product.rating)],
      [t("المواصفات", "Specifications"), t("نص تجريبي: لا توجد مواصفات مفصلة في هذا العرض.", "Sample text: detailed specifications are not part of this demo.")],
    ]) {
      const row = body.insertRow();
      const head = node("th", "", row);
      head.scope = "row";
      node("bdi", label, head);
      node("bdi", value, row.insertCell());
    }
    body.rows[0].className = "product-name";
    groups.replaceChildren(section);
    setText("#fixture-note", t("بيانات منتج تجريبية", "Sample product data"));
  };
  const comparison = () => {
    const body = $("#specifications");
    if (!body || body.tagName !== "TBODY") return;
    const chosen = current();
    const others = Object.keys(ITEMS).filter((id) => id !== chosen.id && make(id).store === chosen.store);
    const three = [chosen, ...[...others, ...Object.keys(ITEMS)].filter((id) => id !== chosen.id).slice(0, 2).map(make)];
    all("#products .product-name bdi").forEach((name, index) => { name.textContent = pick(three[index].name); });
    body.replaceChildren();
    for (const [label, value] of [
      [t("السعر", "Price"), (product) => priceText(product)],
      [t("التقييم", "Rating"), (product) => String(product.rating)],
      [t("المباع", "Sold"), (product) => String(product.sold)],
      [t("المتجر", "Store"), (product) => pick(STORES[product.store])],
    ]) {
      const row = body.insertRow();
      node("th", label, row).scope = "row";
      for (const product of three) node("bdi", value(product), row.insertCell());
    }
    setText("#notice", t("بيانات تجريبية للمعاينة.", "Sample preview data."));
    hide("#sections + .notice");
  };
  const feedback = () => {
    const product = current();
    setText("#product", pick(product.name));
    setText("#summary-product", pick(product.name));
    for (const price of all(".price bdi")) price.textContent = priceText(product);
    setText(".detail-line", t("متوفر", "In stock"));
    const qty = items().find((item) => item.id === product.id)?.qty || 1;
    setText(".summary .price span", t(`· الكمية ${qty}`, `· Quantity ${qty}`));
    hide(".details > p:last-child, #preview-note, #preview");
  };
  const branches = () => {
    const search = $('.map-tools input');
    const [centre, layers] = all(".map-tools button");
    free(".map-tools > *, .directions");
    centre?.addEventListener("click", () => say(t("الخريطة التجريبية في المنتصف.", "The sample map is centred.")));
    layers?.addEventListener("click", () => {
      const on = layers.getAttribute("aria-pressed") !== "true";
      layers.setAttribute("aria-pressed", String(on));
      say(on ? t("طبقة تجريبية مفعّلة.", "Sample layer on.") : t("الطبقة التجريبية متوقفة.", "Sample layer off."));
    });
    search?.addEventListener("input", () => {
      const words = search.value.trim();
      const card = $(".address-card.current");
      card.hidden = !!words && !card.textContent.toLowerCase().includes(words.toLowerCase());
      if (card.hidden) say(t("لا يوجد فرع تجريبي بهذا الاسم.", "No sample branch by that name."));
    });
    $(".directions")?.addEventListener("click", () => say(t("اتجاهات تجريبية: لم تُفتح خريطة حقيقية.", "Sample directions: no real map was opened.")));
    setText("#unavailable", t("الخريطة والعناوين تجريبية.", "The map and addresses are samples."));
  };

  /* ---------- Results (W031) and store collection (W034) ---------- */
  const SPEEDS = [["اليوم", "Today"], ["غداً", "Tomorrow"], ["بضعة أيام", "A few days"], ["في أي وقت", "Any time"]];
  const SORTS = [["ترتيب حسب: الموصى به", "Sort by: Recommended"], ["ترتيب حسب: الأقل سعرًا", "Sort by: Price, low to high"], ["ترتيب حسب: الأعلى سعرًا", "Sort by: Price, high to low"], ["ترتيب حسب: الأعلى تقييمًا", "Sort by: Highest rated"]];
  const CATEGORIES = [["ماك بوك", "MacBook"], ["آي ماك", "iMac"], ["آيباد", "iPad"], ["آيفون", "iPhone"], ["أبل تي في والمنزل", "Apple TV and Home"], ["الإكسسوارات", "Accessories"], ["إيربودز", "AirPods"], ["ساعة أبل", "Apple Watch"]];
  const PER_PAGE = 9;
  const days = (product) => (product.sold % 3) + 1;
  const stocked = (product) => !["canon", "tv"].includes(product.id);
  const listing = () => {
    const found = $(".found");
    const cards = $(".found .cards");
    if (!found || !cards) return;
    const store = demo.frame === "W034";
    const list = store ? remembered("coll", IPHONES()) : remembered("search", EVERYTHING());
    let state = remembered("filters", {});
    const originals = new Map(all(".card", cards).map((card) => [identify(card), card]));
    const template = cards.children[1];
    const side = $(".side-body");
    const boxes = (name) => all(`input[name="${name}"]`, side);
    const SPECS = ["g5", "g6", "g7", "g8", "g9", "g10", "g11", "g12", "g13"];
    const BRAND_IDS = ["apple", "xiaomi", "hp", "samsung", "dell", "lenovo"];

    const sale = (product, i) => (value) => product.off && product.off <= value;
    const tests = {
      price: (p, i) => [(x) => x < 500, (x) => x >= 500 && x <= 2500, (x) => x > 2500][i](riyals(p, p.price)),
      spec: (p, text) => new RegExp(`(^|[^0-9A-Za-z])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^0-9A-Za-z])`, "i").test(`${p.words} `),
    };
    /* Every filter except the named one, so that each option can show how many it would give. */
    const passes = (p, skip) => {
      const on = (key) => key !== skip && state[key] !== undefined && state[key] !== "" && !(Array.isArray(state[key]) && !state[key].length);
      if (on("price") && !tests.price(p, state.price)) return false;
      if (on("min") && riyals(p, p.price) < state.min) return false;
      if (on("max") && riyals(p, p.price) > state.max) return false;
      if (on("brand") && !state.brand.includes(p.brand)) return false;
      if (on("speed") && days(p) > state.speed) return false;
      if (on("stars") && !state.stars.includes(Math.round(p.rating))) return false;
      if (on("sale") && !(p.off && p.off <= state.sale)) return false;
      for (const group of SPECS) if (on(group) && !state[group].some((text) => tests.spec(p, text))) return false;
      if (on("q") && !`${p.name[0]} ${p.name[1]}`.toLowerCase().includes(state.q.toLowerCase())) return false;
      if (state.all !== true && !stocked(p)) return false;
      if (state.branded && !p.brand) return false;
      if (state.flash && !p.off) return false;
      return true;
    };
    const change = (next, keepPage) => {
      state = { ...state, ...next, page: keepPage ? next.page : 1 };
      history.replaceState({ ...history.state, filters: state }, "");
      demo.save({ filters: state });
      draw();
    };

    const card = (id, index) => {
      const product = make(id);
      const original = originals.get(id);
      const item = (original || template).cloneNode(true);
      item.dataset.product = id;
      const art = item.querySelector(".card-art .art");
      if (art) art.hidden = !original;
      const heading = item.querySelector("h3");
      heading.textContent = pick(product.name);
      heading.id = `r-${index}`;
      item.querySelector(".like").setAttribute("aria-labelledby", `like-word r-${index}`);
      item.querySelector(".add").setAttribute("aria-labelledby", `add-word r-${index}`);
      item.querySelector(".like").setAttribute("aria-pressed", "false");
      item.querySelector(".rate b").textContent = String(product.rating);
      item.querySelector(".rate > bdi").textContent = `(${product.sold})`;
      const sold = item.querySelector(".stats > span:last-child");
      sold.replaceChildren(node("bdi", String(product.sold)), document.createTextNode(t(" تم شراؤه", " bought")));
      item.querySelector(".now bdi").textContent = priceText(product);
      const was = item.querySelector(".was");
      was.hidden = !product.was;
      was.querySelector("bdi").textContent = product.was ? priceText(product, product.was) : "";
      item.querySelector(".sale")?.remove();
      if (product.off) {
        const badge = node("p", "", null, "sale");
        node("span", t(`خصم ${product.off}%`, `${product.off}% off`), badge);
        item.querySelector(".card-art").insertBefore(badge, item.querySelector(".like"));
      }
      return item;
    };

    let empty = $("#demo-empty");
    if (!empty) {
      empty = node("div");
      empty.id = "demo-empty";
      empty.setAttribute("role", "status");
      empty.style.padding = "32px 0";
      empty.style.textAlign = "center";
      node("p", t("لا توجد منتجات تطابق هذه الفلاتر.", "No products match these filters."), empty);
      button(empty, t("مسح الفلاتر", "Clear the filters"), () => { state = {}; change({}); }, true);
      cards.after(empty);
    }
    const pages = $(".pages");
    const [previous, next] = all(".step", pages);
    let total = 1;
    const draw = () => {
      const ids = list.ids.filter((id) => passes(make(id)));
      const by = [null, (a, b) => riyals(a, a.price) - riyals(b, b.price), (a, b) => riyals(b, b.price) - riyals(a, a.price), (a, b) => b.rating - a.rating][state.sort || 0];
      if (by) ids.sort((a, b) => by(make(a), make(b)));
      if (state.trend) ids.sort((a, b) => make(b).sold - make(a).sold);
      total = Math.max(1, Math.ceil(ids.length / PER_PAGE));
      const page = Math.min(state.page || 1, total);
      cards.replaceChildren(...ids.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(card));
      linkCards(cards);
      empty.hidden = ids.length > 0;
      pages.hidden = ids.length === 0;
      pages.style.display = ids.length ? "" : "none";
      setText(".count strong", String(ids.length));
      setText(".count b", `"${pick(list.title)}"`);
      const numbers = pages.querySelector("ul");
      numbers.replaceChildren();
      for (let n = 1; n <= total; n++) {
        const item = node("li", "", numbers);
        if (n === page) node("span", String(n), item, "current").setAttribute("aria-current", "page");
        else {
          const link = node("button", String(n), item);
          link.type = "button";
          link.addEventListener("click", () => { change({ page: n }, true); numbers.querySelector(".current").parentElement.scrollIntoView({ block: "nearest" }); });
        }
      }
      previous.disabled = page === 1;
      next.disabled = page === total;
      /* How many products each option would leave. */
      const counted = (group, test) => boxes(group).forEach((input, i) => {
        const number = input.closest("label").querySelector(".num");
        if (number) number.textContent = String(list.ids.filter((id) => { const p = make(id); return passes(p, group === "g1" ? "price" : group === "g2" ? "brand" : group === "g3" ? "stars" : group === "g4" ? "sale" : group) && test(p, i, input); }).length);
      });
      counted("g1", (p, i) => tests.price(p, i));
      counted("g2", (p, i, input) => p.brand === input.value);
      counted("g3", (p, i) => Math.round(p.rating) === 5 - i);
      counted("g4", (p, i) => p.off && p.off <= [15, 25, 50, 65, 75][i]);
      for (const group of SPECS) counted(group, (p, i, input) => tests.spec(p, input.value));
    };

    /* The controls of the page, made to work. */
    free(".side input, .side .more, .found .tools button, .found .tools input");
    hide("#why-filter, #why-spec, #why-tools, #why-pages, #why-foot");
    previous.addEventListener("click", () => change({ page: (state.page || 1) - 1 }, true));
    next.addEventListener("click", () => change({ page: Math.min(total, (state.page || 1) + 1) }, true));
    const money = all(".opts .opt span[data-copy]", side);
    money.slice(0, 3).forEach((label, i) => { label.textContent = [t("أقل من 500 ر.س", "Under SAR 500"), t("500 - 2500 ر.س", "SAR 500 - 2500"), t("أكثر من 2500 ر.س", "Over SAR 2500")][i]; });
    boxes("g1").forEach((input, i) => {
      input.checked = state.price === i;
      input.addEventListener("change", () => change({ price: i }));
    });
    all(".ends input", side).forEach((input, i) => {
      const key = i ? "min" : "max";
      input.value = state[key] ?? "";
      input.placeholder = i ? "0" : "10000";
      input.inputMode = "numeric";
      input.addEventListener("change", () => {
        const digits = input.value.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\d.]/g, "");
        input.value = digits;
        change({ [key]: digits ? Number(digits) : "" });
      });
    });
    const checks = (group, key, value) => boxes(group).forEach((input, i) => {
      const own = value(input, i);
      input.value = own;
      input.checked = (state[key] || []).includes(own);
      input.addEventListener("change", () => change({ [key]: boxes(group).filter((other) => other.checked).map((other) => (key === "stars" ? Number(other.value) : other.value)) }));
    });
    const brandList = boxes("g2")[0]?.closest("ul");
    const more = $(".side .more");
    const allBrands = () => {
      for (const id of ["sony", "canon", "anker", "aldo"]) {
        const item = brandList.lastElementChild.cloneNode(true);
        item.querySelector(".opt").textContent = pick(BRANDS[id]);
        brandList.append(item);
        const input = item.querySelector("input");
        input.value = id;
        input.checked = (state.brand || []).includes(id);
        input.addEventListener("change", () => change({ brand: boxes("g2").filter((other) => other.checked).map((other) => other.value) }));
      }
    };
    checks("g2", "brand", (input, i) => BRAND_IDS[i]);
    if (more) {
      more.textContent = t("عرض كل العلامات", "View all brands");
      more.addEventListener("click", () => { allBrands(); more.hidden = true; draw(); });
    } else if (brandList) allBrands();
    checks("g3", "stars", (input, i) => String(5 - i));
    boxes("g4").forEach((input, i) => {
      const value = [15, 25, 50, 65, 75][i];
      input.checked = state.sale === value;
      input.addEventListener("change", () => change({ sale: value }));
    });
    for (const group of SPECS) checks(group, group, (input) => input.closest("label").querySelector(".opt").textContent.trim());
    const speed = $(".speed", side);
    if (speed) {
      speed.removeAttribute("aria-disabled");
      speed.removeAttribute("aria-describedby");
      speed.style.cursor = "pointer";
      const words = all("p span", speed);
      const show = (level) => {
        speed.setAttribute("aria-valuenow", String(level));
        speed.setAttribute("aria-valuetext", pick(SPEEDS[level - 1]));
        words.forEach((word, i) => { word.style.fontWeight = i === level - 1 ? "700" : ""; word.style.color = i === level - 1 ? "#4b2fb8" : ""; });
      };
      const set = (level) => { const value = Math.min(4, Math.max(1, level)); show(value); change({ speed: value === 4 ? "" : value }); };
      words.forEach((word, i) => word.addEventListener("click", () => set(i + 1)));
      speed.addEventListener("keydown", (event) => {
        const forward = lang === "ar" ? "ArrowLeft" : "ArrowRight";
        const step = event.key === forward || event.key === "ArrowUp" ? 1 : event.key.startsWith("Arrow") ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        set(Number(speed.getAttribute("aria-valuenow")) + step);
      });
      show(state.speed || 4);
    }
    /* The small search boxes narrow the list of filters. */
    for (const input of all(".side .pill input", side.parentElement)) {
      input.addEventListener("input", () => {
        const words = input.value.trim().toLowerCase();
        const inner = input.closest(".group-body");
        const rows = inner ? all("li", inner) : all(".group", side).filter((group) => (input.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING));
        for (const row of rows) { row.hidden = !row.textContent.toLowerCase().includes(words); }
      });
    }
    const chips = all(".chips button");
    [["branded"], ["trend"], ["flash"]].forEach(([key], i) => {
      const chip = chips[i];
      if (!chip) return;
      const show = () => { chip.setAttribute("aria-pressed", String(!!state[key])); chip.style.borderColor = state[key] ? "#4b2fb8" : ""; chip.style.background = state[key] ? "#efeafd" : ""; };
      show();
      chip.addEventListener("click", () => { change({ [key]: !state[key] }); show(); });
    });
    const sort = $(".sort button");
    if (sort) {
      const label = sort.querySelector("span");
      label.textContent = pick(SORTS[state.sort || 0]);
      sort.addEventListener("click", () => { change({ sort: ((state.sort || 0) + 1) % SORTS.length }); label.textContent = pick(SORTS[state.sort]); });
    }
    const available = $(".sort input");
    if (available) {
      available.checked = state.all !== true;
      const tick = available.nextElementSibling;
      const show = () => { if (tick) tick.style.visibility = available.checked ? "" : "hidden"; };
      show();
      available.addEventListener("change", () => { show(); change({ all: !available.checked }); });
    }
    const within = $(".tools > .pill input");
    if (within) {
      within.value = state.q || "";
      within.setAttribute("aria-label", t("ابحث في القائمة", "Search the list"));
      within.placeholder = t("ابحث في القائمة", "Search the list");
      within.addEventListener("input", () => change({ q: within.value.trim() }));
    }
    if (store) {
      setText("#col-title", pick(list.title));
      setText(".collection nav [aria-current]", pick(list.title));
      setText("#col-title + p", t("منتجات تجريبية من متجر تجريبي.", "Sample products from a sample store."));
      if (list.store && list.store !== "apple") hide(".collection nav a");
    } else setText("main > h1 span", t(`نتائج: ${pick(list.title)}`, `Results: ${pick(list.title)}`));
    draw();
  };

  /* ---------- Basket, checkout and receipt (their rules belong to the account slice) ---------- */
  const basketLines = () => items().map((item) => ({ ...make(item.id), qty: item.qty || 1 }));
  const sums = (list) => {
    const price = list.reduce((sum, line) => sum + riyals(line, line.price) * line.qty, 0);
    const full = list.reduce((sum, line) => sum + riyals(line, line.was || line.price) * line.qty, 0);
    return { price, full, saving: price - full, count: list.reduce((sum, line) => sum + line.qty, 0) };
  };
  const unit = (line, amount) => sar(riyals(line, amount)) + (line.usd ? ` (${priceText(line, amount)})` : "");
  const basketPage = () => {
    const list = basketLines();
    const seller = $("#basket .seller");
    /* A basket the person emptied, for example by paying, does not show the drawn sample items again. */
    if (!list.length && Array.isArray(demo.read().basket)) return location.replace(demo.address("W037"));
    if (!list.length || !seller) return;
    const row = seller.querySelector(".product");
    const holder = seller.parentElement;
    const groups = new Map();
    for (const line of list) groups.set(line.store, [...(groups.get(line.store) || []), line]);
    holder.replaceChildren(...[...groups].map(([store, members]) => {
      const section = seller.cloneNode(true);
      const title = section.querySelector("h2");
      title.replaceChildren(title.children[0], title.children[1], document.createTextNode(pick(STORES[store])));
      section.querySelector("ul").replaceChildren(...members.map((line) => {
        const item = row.cloneNode(true);
        item.dataset.product = line.id;
        item.querySelector("h3").textContent = pick(line.name);
        item.querySelector(".options")?.remove();
        item.querySelector(".prices strong").textContent = unit(line, line.price);
        item.querySelector(".prices s").textContent = line.was ? unit(line, line.was) : "";
        item.querySelector(".quantity bdi").textContent = String(line.qty);
        return item;
      }));
      return section;
    }));
    const total = sums(list);
    setText("#basket-title", t(`السلة (${total.count} عناصر محددة)`, `Basket (${total.count} items selected)`));
    const rows = all(".totals dl div");
    rows[0].querySelector("dt").textContent = t(`المجموع الفرعي (${total.count} عناصر)`, `Subtotal (${total.count} items)`);
    [total.full, total.saving, null, null, total.price].forEach((value, i) => { if (value !== null) rows[i].querySelector("dd").textContent = sar(value); });
  };
  const removalPage = () => {
    const first = $("#line");
    if (!first || !items().length) return;
    const list = basketLines();
    const holder = first.parentElement;
    const other = holder.children[1].cloneNode(true);
    other.querySelector(".action-note")?.remove();
    all(".stores > section").slice(1).forEach((section) => section.remove());
    all(".action-note", holder.parentElement).forEach((note) => note.remove());
    const fill = (item, line) => {
      item.dataset.product = line.id;
      item.querySelector("h3").textContent = pick(line.name);
      item.querySelector(".options")?.remove();
      item.querySelector(".prices strong").textContent = unit(line, line.price);
      item.querySelector(".prices s").textContent = line.was ? unit(line, line.was) : "";
      item.querySelector(".qty").lastChild.textContent = ` ${line.qty}`;
      return item;
    };
    fill(first, list[0]);
    holder.replaceChildren(first, ...list.slice(1).map((line, i) => {
      const item = fill(other.cloneNode(true), line);
      item.querySelector("h3").id = `demo-line-${i}`;
      item.querySelector("input").setAttribute("aria-labelledby", `demo-line-${i}`);
      return item;
    }));
    setText("#s1", t("سلة تجريبية", "Sample basket"));
    setText("#remove .chosen .spoken span", pick(list[0].name));
    setText('#remove .chosen [aria-hidden="true"] span', pick(list[0].name));
    setText("#remove .chosen strong span", unit(list[0], list[0].price));
    const totals = () => {
      const now = sums(basketLines());
      setText("#bag-title", t(`عرباتك (${now.count} عناصر)`, `Your basket (${now.count} items)`));
      setText('[data-copy="subtotal"]', t(`المجموع الفرعي (${now.count} عناصر)`, `Subtotal (${now.count} items)`));
      setText('[data-copy="subtotalValue"]', sar(now.full));
      setText('[data-copy="savingValue"]', sar(now.saving));
      setText('[data-copy="shippingValue"]', t("مجاني", "Free"));
      setText('[data-copy="totalValue"]', sar(now.price));
      const stale = $("#stale");
      if (stale) stale.style.display = "none";
    };
    totals();
    new MutationObserver(() => {
      const shown = all("li.product", holder).filter((item) => !item.hidden);
      const basket = items();
      if (shown.length !== basket.length) return;
      const next = basket.map((item, i) => ({ ...item, qty: Number(shown[i].querySelector(".qty").lastChild.textContent) || 1 }));
      if (next.every((item, i) => item.qty === basket[i].qty)) return;
      demo.save({ basket: next });
      totals();
    }).observe(holder, { subtree: true, childList: true, characterData: true });
    let removed;
    $("#confirm")?.addEventListener("click", () => { removed = items()[0]; setTimeout(totals, 50); });
    holder.addEventListener("click", (event) => {
      if (!event.target.closest(".undo") || !removed) return;
      demo.save({ basket: [removed, ...items()] });
      removed = undefined;
      totals();
    });
  };
  const checkoutSummary = () => {
    const amounts = all("aside.summary-shell dd [data-money]");
    if (!items().length || !amounts.length) return;
    const total = sums(basketLines());
    setText('[data-copy="subtotal"]', t(`المجموع الفرعي (${total.count} عناصر)`, `Subtotal (${total.count} items)`));
    amounts[0].textContent = sar(total.full);
    amounts[1].textContent = sar(total.saving);
    const update = () => {
      const fee = { "same-day": 12.99, express: 5.99, standard: 0 }[$("input[name=method]:checked")?.value] || 0;
      setText("#fee", sar(fee));
      setText("#total", sar(total.price + fee));
    };
    for (const radio of all("input[name=method]")) radio.addEventListener("change", update);
    all("[data-money]", $(".options")).forEach((price) => { price.textContent = sar(Number(price.dataset.money)); });
    update();
  };
  const paymentSummary = () => {
    const amounts = all(".summary-shell dd.money");
    if (!amounts.length || !items().length) return;
    const list = basketLines();
    const total = sums(list);
    all(".summary-shell dt")[0].textContent = t(`المجموع الفرعي (${total.count} عناصر)`, `Subtotal (${total.count} items)`);
    const filled = $("#promo-filled");
    const update = () => {
      const pay = filled.hidden ? total.price : total.price * 0.9;
      amounts[0].textContent = sar(total.full);
      amounts[1].textContent = sar(pay - total.full);
      amounts[2].textContent = sar(pay);
      demo.save({ order: { id: list[0].id, more: total.count - 1, total: pay } });
    };
    new MutationObserver(update).observe(filled, { attributes: true, attributeFilter: ["hidden"] });
    update();
  };
  const receiptPage = () => {
    const order = demo.read().order;
    if (!order || !$("#receipt")) return;
    const amounts = all(".backdrop .summary bdi");
    [order.total, 0, order.total].forEach((value, i) => { if (amounts[i]) amounts[i].textContent = sar(value); });
    const name = pick(make(order.id).name);
    setText(".receipt .product h2", order.more ? t(`${name} و${order.more} أخرى`, `${name} and ${order.more} more`) : name);
    setText(".receipt .product p bdi:only-child", sar(order.total));
  };

  /* What each page shows, filled in before the page's own demo rules run. */
  const fillPage = () => {
    const frame = demo.frame;
    if (PRODUCT.includes(frame)) { remembered("product", "macbook"); productPage(); }
    if (frame === "W023") { remembered("product", "macbook"); specifications(); }
    if (frame === "W026") { remembered("product", "macbook"); comparison(); }
    if (frame === "W028") { remembered("product", "macbook"); feedback(); }
    if (frame === "W031" || frame === "W034") listing();
    if (frame === "W036") basketPage();
    if (frame === "W038") removalPage();
    if (frame === "W039" || frame === "W040") checkoutSummary();
    if (frame === "W041" || frame === "W042") paymentSummary();
    if (frame === "W043" || frame === "W044") receiptPage();
    /* Home, product and store pages. */
    free("#newsletter, #news, .subscribe-button, .news button");
    hide("#news-reason, #categories-note, #banner-note, #similar-reason, #shop-reason, #toast-reason, #share-note, #sort-reason, #all-reason, #why-cats, #why-store, #why-foot");
    hide("#r-stores, #r-deals, #r-month, #r-more, #r-perfume, #r-watch, #r-charger, #r-view");
    free(".stores-buttons button, .shop-actions button, .stores .round, .deals button, .month button, .more button, .tiles .cta, .perfume-banner button, .offers button, .banner-button, .similar button, .toast-go, .share-nets button");
    linkCards();
  };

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
      { from: "W003", on: '#browse-panel [data-name]', text: word("Smartphones"), run: () => demo.save({ coll: IPHONES() }), to: "W034" },
      { from: "W003", on: "#browse-panel [data-name]", run: (element) => { topic(demo.label(element)); }, to: "W031" },
      { from: "W004", on: "#confirm-yes", run: () => { demo.save({ signedIn: false }); }, to: "W011" },
      { from: "W004", on: "#confirm-stay", back: true, to: "W001" },
      { from: "W008", on: "#cart-panel .close, #cart-panel .keep", back: true, to: "W001" },
      { from: "W009", on: "#notice-close", back: true, to: "W001" },

      /* Search */
      { from: "W007", on: "#search-panel .history .row .label", text: ["كعب عالي", "High heels"], run: (element) => { demo.save({ query: demo.label(element), searched: true }); }, to: "W032" },
      { from: SEARCH, on: "#search-panel .chips li, #search-panel .products .row, #search-panel .history .row .label", run: (element) => { const query = demo.label(element); demo.save({ query, searched: true }); results([query, query], searchList(query)); }, to: "W031" },
      { from: ["W006", "W007"], on: "#search-panel .store", run: () => { openStore("market"); return false; } },
      { from: "W007", on: "#search-panel .row-action", run: (button) => { button.closest("li").remove(); return false; } },

      /* Home */
      { from: "W001", on: ".stores-buttons .solid", to: "V001" },
      { from: "W001", on: ".stores-buttons .outline", run: () => { allStores(); return false; } },
      { from: "W001", on: ".store-grid .store:first-child .browse", to: "W033" },
      { from: "W001", on: ".store-grid .store:nth-child(n+2) .browse", run: (control) => { openStore(["market", "furniture", "bags"][all(".store-grid .store").indexOf(control.closest(".store")) - 1] || "market"); return false; } },
      { from: "W001", on: ".store-grid .invest", run: (control) => { invest(control.closest(".store").querySelector("h3").textContent.trim()); return false; } },
      { from: "W001", on: ".banner-button", run: () => demo.save({ coll: IPHONES() }), to: "W034" },
      { from: "W001", on: ".categories .view-all", to: "W003" },
      { from: "W001", on: ".category-grid li", run: (tile) => { topic(tile.querySelector(".spoken").textContent.trim()); }, to: "W031" },
      { from: "W001", on: ".cta.white", run: () => deals(), to: "W031" },
      { from: "W001", on: ".tile.watch .cta", run: () => topic("Watches"), to: "W031" },
      { from: "W001", on: ".tile.charger .cta", run: () => topic("Chargers"), to: "W031" },
      { from: "W001", on: ".perfume-banner .cta", run: () => topic("Perfumes"), to: "W031" },
      { from: "W001", on: ".stores .round:not(.fav), .deals .round:not(.fav), .month .round:not(.fav), .more .round:not(.fav)", run: (arrow) => { turn(arrow); return false; } },
      { from: "W001", on: ".card .add", run: (control) => { addCard(control); return false; } },
      { from: "W001", on: ".card .fav", run: (control) => { favourite(control); return false; } },
      { from: ["W001", "W031", "W033", "W034", ...PRODUCT.filter((frame) => frame !== "W027")], setup: [uncover], on: ".card a.demo-product, .card .card-art .art, .card .shot .ph", run: (element) => openProduct(element.closest(".card")), to: "W022" },

      /* Links of the header and footer that have no page in the demo */
      { from: HEADER, setup: [uncover], on: ".store-header .top-links [data-copy]", run: (link) => { info(demo.label(link)); return false; } },
      { from: ["W001", ...PRODUCT.filter((frame) => frame !== "W027")], setup: [uncover], on: ".footer-cols li", run: (link) => { info(demo.label(link)); return false; } },
      { from: ["W033", "W034"], on: '.foot-links [role="link"], .foot-links [data-copy]', run: (link) => { info(demo.label(link)); return false; } },
      { from: ["W001", ...PRODUCT.filter((frame) => frame !== "W027")], setup: [uncover], on: ".subscribe-button", run: (control) => { subscribe(control); return false; } },
      { from: ["W033", "W034"], on: ".news button", run: (control) => { subscribe(control); return false; } },

      /* Notifications and languages */
      { from: "W009", on: "#mark-read", run: () => { say(t("لا توجد إشعارات لتحديدها.", "There are no notifications to mark.")); return false; } },
      { from: "W009", on: '#notice-panel .tabs button', run: () => { say(t("لا توجد عروض تجريبية الآن.", "There are no sample offers now.")); return false; } },
      { from: "W010", on: "#pick-list button", run: () => { say(t("العربية والإنجليزية فقط في هذا العرض.", "Only Arabic and English are in this demo.")); return false; } },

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
      { from: except(PRODUCT, "W027", "W030"), on: ".add-basket", run: () => { add(current().id, quantity()); }, to: "W028" },
      { from: except(PRODUCT, "W027", "W030"), on: ".buy-now", run: () => { add(current().id, quantity()); }, to: "W039" },
      { from: except(PRODUCT, "W027", "W030"), on: ".shop .browse", run: () => { openStore(current().store); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".shop .invest", run: () => { invest(pick(STORES[current().store])); return false; } },
      { from: except(PRODUCT, "W027"), setup: [uncover], on: ".similar .arrows .round", run: (arrow) => { turn(arrow); return false; } },
      { from: "W029", on: ".toast-go", run: () => { wishlist(); return false; } },
      { from: "W030", on: ".share-nets button", run: (control) => { say(t(`مشاركة تجريبية: لم يُرسل شيء إلى ${demo.label(control)}.`, `Sample share: nothing was sent to ${demo.label(control)}.`)); return false; } },
      { from: ["W024", "W029"], on: ".sorting .pick", run: (control) => { sortReviews(control); return false; } },
      { from: ["W024", "W029"], on: ".show-all", run: (control) => { control.hidden = true; say(t("هذه كل المراجعات التجريبية.", "These are all the sample reviews.")); return false; } },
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

      { from: "W028", on: "main .actions button", text: word("أضف إلى السلة", "Add to Cart"), setup: [() => $("dialog")?.close()], run: () => { add(current().id); say(t("أُضيف إلى السلة", "Added to the basket")); return false; } },

      /* Results */
      { from: ["W031", "W033", "W034"], on: ".card .add", run: (control) => { addCard(control); return false; } },
      { from: ["W031", "W033", "W034"], on: ".card .like", run: (control) => { favourite(control); return false; } },
      { from: "W032", on: ".home-button", to: "W001" },
      { from: "W032", on: "main .all", to: "W003" },

      /* Store */
      { from: "W033", on: '.explore[aria-labelledby$="cat-c1"]', run: () => demo.save({ product: "macbook" }), to: "W022" },
      { from: "W033", on: '.explore[aria-labelledby$="cat-c4"]', run: () => demo.save({ coll: IPHONES() }), to: "W034" },
      { from: "W033", on: ".cat button.explore:not([aria-labelledby$='cat-c1'])", run: (control) => {
        const name = control.closest(".cat").querySelector("h3").textContent.trim();
        const [ar, en] = CATEGORIES.find((pair) => pair.includes(name)) || [name, name];
        demo.save({ coll: { title: [ar, en], ids: samples(ar, en, 8, "apple"), store: "apple" } });
      }, to: "W034" },
      { from: "W033", on: ".store-actions button", text: word("الدردشة مع المشرف", "Chat with the manager"), run: () => { chat(); return false; } },
      { from: "W033", on: ".store-actions .square", run: () => { share(t("مشاركة المتجر", "Share the store"), "https://souqak.example/sample-store"); return false; } },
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
      W003: () => hide("#browse-note"),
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
      W032: () => {
        const query = demo.read().query;
        if (query) setText("main.empty h1", t(`لا توجد نتائج لـ "${query}"`, `No results for "${query}"`));
        setText("#why", "");
      },
      W033: () => hide("#why-cats, #why-store, #why-foot"),
      W035: () => branches(),
    },
  });
})();
