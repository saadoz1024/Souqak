/* Slice A, the shop: W001-W010, W022-W035 and the website header. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const t = demo.t;
  const $ = (selector) => document.querySelector(selector);
  const setText = (selector, text) => { const element = $(selector); if (element) element.textContent = text; };

  /* Frames that carry the website header. */
  const HEADER = ["W001", "W002", "W003", "W004", "W005", "W006", "W007", "W008", "W009", "W010", "W022", "W023", "W024", "W025", "W026", "W027", "W029", "W030", "W031", "W032", "W033", "W034", "W035", "W036", "W037", "W038", "W039", "W040", "W041", "W042", "W044", "W051"];
  /* Some frames open with a box or panel over the header; it works once the person has closed it. */
  const uncover = () => {
    for (const box of document.querySelectorAll("dialog[open]")) box.close();
    if (document.querySelector("#language-panel:not([hidden]), #account-panel:not([hidden]), #cart-panel:not([hidden]), #notice-panel:not([hidden])")) document.body.click();
  };
  const PRODUCT = ["W022", "W023", "W024", "W025", "W026", "W027", "W029", "W030"];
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
  /* id: [Arabic, English, price and old price in riyals, rating, sold, brand, store, words: the kind first, then what a search or filter may ask for].
     The design has a picture of each of these, and art/website-1.json names it by the same id. Every list, search and store holds only these, in this order. */
  const CLOTHES = "ملابس قميص سترة جاكيت معطف جينز سروال سراويل بنطلون تيشيرت هودي shirt t-shirt jacket coat jeans trousers hoodie";
  const ITEMS = {
    macbook: ["ماك بوك إير 13 بوصة من آبل بشريحة M4، 256 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 256 GB", 3187.46, 3360.94, 4.5, 3171, "apple", "apple", "laptop electronics computer لابتوب حاسوب 16GB Apple M4 13\" macOS silver فضي 1080p 60 Hz USB4"],
    watch10: ["ساعة آبل سيريس 10 GPS بحجم 46 مم، علبة من الألمنيوم باللون الوردي الذهبي", "Apple Watch Series 10 GPS 46 mm, rose gold aluminium case", 1799, 1999, 4.8, 1240, "apple", "apple", "watch watches electronics smart ساعات ذكية"],
    chair: ["كرسي بذراعين من القماش، رمادي", "Fabric armchair, grey", 799, 1598, 4.7, 860, "sultan", "furniture", "chair furniture أثاث كراسي"],
    perfume: ["عطر ميستيكال ميستيك من أروما باشنز", "Aroma Passions Mystical Mystique perfume", 220, 0, 4.6, 2140, "aroma", "market", "perfume beauty عطور"],
    airpodspro: ["سماعات إيربودز برو من أبل مع علبة الشحن", "Apple AirPods Pro with charging case", 949, 1265, 4.9, 3420, "apple", "apple", "earphones headphones earbuds audio electronics سماعة"],
    sweatshirt: ["سويت شيرت قطني، أزرق داكن", "Cotton sweatshirt, dark blue", 159, 265, 4.4, 980, "souqak", "market", `clothes ${CLOTHES} blue أزرق`],
    robot: ["مكنسة روبوت من eufy، أسود", "eufy robot vacuum, black", 899, 1199, 4.7, 1530, "eufy", "market", "robot homecare home electronics cleaner منزل تنظيف black أسود"],
    cat: ["غذاء قطط من غودلاندز بالدجاج والخضار، كيس 1.43 كجم", "Goodlands cat food, chicken and vegetables, 1.43 kg bag", 189, 236, 4.7, 1500, "goodlands", "market", "petfood pet food طعام حيوانات"],
    oranges: ["برتقال طازج، 1 كجم", "Fresh oranges, 1 kg", 8, 0, 4.6, 5200, "souqak", "market", "fruit food طعام فواكه"],
    iphone17pro: ["آيفون 17 برو، 256 جيجابايت، برتقالي", "iPhone 17 Pro, 256 GB, orange", 5299, 0, 4.9, 2900, "apple", "apple", "phone smartphone electronics هاتف جوال 12GB 120 Hz"],
    handbag: ["حقيبة يد جلدية فاخرة للنساء، تصميم عصري", "Premium leather handbag for women", 350, 438, 4.5, 3000, "souqak", "bags", "bag bags حقائب شنطة"],
    shoes: ["حذاء رياضي مريح للرجال", "Comfortable sports shoes for men", 280, 0, 4.7, 2800, "souqak", "market", "shoes sneakers adidas أحذية أديداس أديباس"],
    ipad: ["آيباد ميني بشاشة 8.3 بوصة، رمادي فلكي", "iPad mini with 8.3-inch display, space grey", 2099, 2299, 4.8, 1310, "apple", "apple", "tablet electronics لوحي 60 Hz"],
    xbox: ["وحدة تحكم لاسلكية إكس بوكس من مايكروسوفت، أزرق وأسود", "Microsoft Xbox wireless controller, blue and black", 549, 0, 4.6, 1720, "microsoft", "market", "controller gaming electronics ألعاب blue black أزرق أسود"],
    airpodsmax: ["سماعات رأس إيربودز ماكس من أبل، عازلة للضوضاء", "Apple AirPods Max noise-cancelling headphones", 2199, 2749, 4.6, 1180, "apple", "apple", "headset headphones audio electronics سماعة"],
    deodorant: ["مزيل عرق دوف للرجال Clean Comfort", "Dove Men+Care Clean Comfort deodorant", 25, 0, 4.3, 4100, "dove", "market", "care beauty عناية"],
    snacks: ["رقائق بطاطس وشوكولاتة", "Potato crisps and chocolate", 19, 0, 4.4, 3600, "souqak", "market", "snack sweets food طعام حلويات تسالي"],
    imac: ["آي ماك 27 بوصة بشاشة Retina 5K", "iMac 27-inch with Retina 5K display", 6999, 9999, 4.2, 410, "apple", "apple", "desktop electronics computer كمبيوتر حاسوب Intel Core i5 8GB macOS 1080p 60 Hz"],
    watchse: ["ساعة ذكية أبل ووتش SE، شاشة Retina", "Apple Watch SE smartwatch, Retina display", 1099, 1465, 4.8, 1500, "apple", "apple", "watch watches electronics ساعات"],
    macpro14: ["ماك بوك برو 14 بوصة M1", "MacBook Pro 14-inch M1", 6499, 7649, 4.9, 760, "apple", "apple", "laptop electronics computer لابتوب حاسوب 16GB 14\" macOS silver فضي 1080p 120 Hz USB4"],
    macpro16: ["ماك بوك برو 16 بوصة i7", "MacBook Pro 16-inch i7", 5299, 8833, 4.1, 520, "apple", "apple", "laptop electronics computer لابتوب حاسوب Intel Core i7 16GB 16\" macOS silver فضي 720p 60 Hz"],
    airpods: ["سماعات إيربودز 4 من أبل", "Apple AirPods 4", 549, 0, 4.5, 2600, "apple", "apple", "earphones headphones earbuds audio electronics سماعة"],
    appletv: ["أبل تي في 4K مع جهاز التحكم", "Apple TV 4K with Siri Remote", 599, 0, 4.7, 930, "apple", "apple", "tv television electronics تلفاز تلفزيون"],
    case: ["غطاء سيليكون لآيفون، أزرق", "Apple silicone case for iPhone, blue", 199, 0, 4, 2250, "apple", "apple", "accessory accessories cover إكسسوارات كفر blue"],
    cable: ["كابل شحن USB مع محول", "USB charging cable with adapter", 99, 0, 4.2, 1960, "souqak", "market", "accessory accessories charger cable electronics إكسسوارات شاحن"],
    mouse: ["فأرة لاسلكية من لوجيتك", "Logitech wireless mouse", 399, 0, 4.8, 1340, "logitech", "market", "accessory accessories mouse electronics computer إكسسوارات ماوس"],
    blackchair: ["كرسي أسود بأرجل معدنية", "Black chair with metal legs", 149, 0, 3.4, 640, "sultan", "furniture", "chair furniture أثاث كراسي black"],
    plumbag: ["حقيبة يد جلدية بجيب أمامي، لون برقوقي", "Leather handbag with front pocket, plum", 420, 0, 4.6, 710, "souqak", "bags", "bag bags حقائب شنطة"],
    hoodie: ["هودي للأطفال، أخضر وبني", "Kids' hoodie, green and brown", 89, 119, 4.7, 1450, "souqak", "market", `clothes ${CLOTHES} kids`],
    salmon: ["شرائح سلمون مجمدة، 500 جم", "Frozen salmon fillets, 500 g", 69, 0, 4.5, 890, "souqak", "market", "frozen fish food طعام سمك"],
    dairy: ["مجموعة ألبان وأجبان", "Milk and cheese selection", 45, 0, 4.6, 1990, "souqak", "market", "dairy food طعام حليب جبن"],
    baby: ["مجموعة العناية بالطفل", "Baby care set", 119, 149, 4.8, 1650, "souqak", "market", "baby child kids أطفال رضع"],
    cleaning: ["مجموعة نايس: صابون يدين وجل غسيل", "Nice hand soap and laundry gel set", 39, 52, 4.4, 1380, "nice", "market", "homecare home cleaner منزل تنظيف منظف"],
    iphoneair: ["آيفون إير، 256 جيجابايت، أزرق سماوي", "iPhone Air, 256 GB, sky blue", 4899, 0, 4.7, 1150, "apple", "apple", "phone smartphone electronics هاتف جوال 12GB 120 Hz blue"],
    iphone17: ["آيفون 17، 256 جيجابايت، أسود", "iPhone 17, 256 GB, black", 3799, 0, 4.8, 2450, "apple", "apple", "phone smartphone electronics هاتف جوال 8GB 120 Hz black"],
    iphone16: ["آيفون 16، 128 جيجابايت، أزرق", "iPhone 16, 128 GB, blue", 3199, 3599, 4.8, 3050, "apple", "apple", "phone smartphone electronics هاتف جوال 8GB 60 Hz blue"],
    iphone16e: ["آيفون 16e، 128 جيجابايت، أسود", "iPhone 16e, 128 GB, black", 2599, 0, 4.4, 1270, "apple", "apple", "phone smartphone electronics هاتف جوال 8GB 60 Hz black"],
    iphone15pro: ["آيفون 15 برو، 128 جيجابايت، تيتانيوم أزرق", "iPhone 15 Pro, 128 GB, blue titanium", 3599, 4499, 4.7, 1890, "apple", "apple", "phone smartphone electronics هاتف جوال 8GB 120 Hz blue"],
    iphone15max: ["آيفون 15 برو ماكس، 256 جيجابايت، تيتانيوم طبيعي", "iPhone 15 Pro Max, 256 GB, natural titanium", 4199, 5249, 4.7, 1560, "apple", "apple", "phone smartphone electronics هاتف جوال 8GB 120 Hz"],
    iphone13pro: ["آيفون 13 برو، 128 جيجابايت، ذهبي", "iPhone 13 Pro, 128 GB, gold", 2499, 0, 4.6, 980, "apple", "apple", "phone smartphone electronics هاتف جوال 120 Hz"],
    iphone13: ["آيفون 13، 128 جيجابايت، أحمر", "iPhone 13, 128 GB, red", 1899, 2373, 4.5, 2210, "apple", "apple", "phone smartphone electronics هاتف جوال 4GB 60 Hz"],
    iphone12: ["آيفون 12، 64 جيجابايت، أخضر", "iPhone 12, 64 GB, green", 1399, 1999, 4.2, 1830, "apple", "apple", "phone smartphone electronics هاتف جوال 4GB 60 Hz"],
  };
  const LIST = Object.keys(ITEMS);
  /* Names that the approved pages draw on cards although the design has no picture of that product. They open a page of their own, and no list holds them. */
  const NAMED = {
    s23: ["هاتف ذكي سامسونج جالكسي S23، ذاكرة 256 جيجابايت", "Samsung Galaxy S23 smartphone, 256GB", 2799, 3732, 4.7, 2100, "samsung", "market", "phone"],
    aldo: ["حقيبة يد جلدية فاخرة من ألدو، لون أسود", "Aldo premium leather handbag, black", 349, 436, 4.7, 2100, "aldo", "bags", "bag"],
    buds: ["سماعات أذن لاسلكية من سوني، عازلة للضوضاء", "Sony wireless noise-cancelling earphones", 599, 799, 4.7, 2100, "sony", "market", "earphones"],
    dress: ["فستان سهرة أنيق من تصميم تجريبي، مقاس M", "Elegant evening dress, sample design, size M", 249, 415, 4.7, 2100, "", "bags", "clothes"],
    anker: ["سماعات أذن لاسلكية أنكر، تصميم مريح", "Anker wireless earphones, comfortable design", 599, 705, 4.5, 800, "anker", "market", "earphones"],
    canon: ["كاميرا كانون EOS 90D، عدسة 18-55 ملم", "Canon EOS 90D camera with 18-55 mm lens", 3299, 3666, 4.9, 700, "canon", "market", "camera"],
    dell: ["جهاز لابتوب ديل XPS 13، معالج i7، 16 جيجابايت", "Dell XPS 13 laptop, i7 processor, 16GB", 5499, 6469, 4.4, 400, "dell", "market", "laptop"],
    tv: ["جهاز تلفاز OLED سوني، دقة 4K، شاشة 55 بوصة", "Sony OLED TV, 4K, 55 inch", 3999, 5713, 4.6, 300, "sony", "market", "tv"],
  };
  /* How the drawn cards are recognised by their name. */
  const DRAWN = { s23: /S23/, aldo: /ألدو|Aldo/i, buds: /من سوني|Sony wireless/i, dress: /فستان سهرة أنيق من تصميم|dress(, sample| by Rima)/i, watchse: /ووتش SE|Watch SE/i, anker: /أنكر|Anker/i, canon: /EOS 90D/i, dell: /XPS 13/i, tv: /OLED TV|تلفاز OLED/i };
  const BRANDS = { apple: ["أبل", "Apple"], sultan: ["أثاث السلطان", "Al Sultan"], aroma: ["أروما باشنز", "Aroma Passions"], souqak: ["سوقك", "Souqak"], eufy: ["eufy", "eufy"], goodlands: ["غودلاندز", "Goodlands"], microsoft: ["مايكروسوفت", "Microsoft"], dove: ["دوف", "Dove"], logitech: ["لوجيتك", "Logitech"], nice: ["نايس", "Nice"] };
  const STORES = {
    apple: ["المتجر الرسمي لأبل", "Official Apple store"],
    market: ["متجر سوقك", "Souqak Market"],
    furniture: ["متجر أثاث السلطان", "Al Sultan Furniture"],
    bags: ["متجر حقائب زارا", "Zara Bags store"],
  };
  /* Without this mark an Arabic line shows "M4، 256" the other way round. */
  const inOrder = (text) => text.replace(/([A-Za-z0-9])، (?=\d)/g, "$1\u200f، ");
  const make = (wanted) => {
    const id = ITEMS[wanted] || NAMED[wanted] ? wanted : "macbook";
    const [ar, en, price, was, rating, sold, brand, store, words] = ITEMS[id] || NAMED[id];
    return { id, name: [inOrder(ar), en], price, was, off: was ? Math.round((1 - price / was) * 100) : 0, rating, sold, brand, store, words };
  };
  const sar = (amount) => (lang === "en" ? `SAR ${amount.toFixed(2)}` : `${amount.toFixed(2)} ر.س`);
  /* The pages that the design draws for the MacBook give its price in dollars. */
  const ownPrice = (product) => (product.id === "macbook" ? `$${(product.price / 3.75).toFixed(2)}` : sar(product.price));

  /* Which product a drawn or written card shows. */
  const identify = (card) => {
    if (!card) return "macbook";
    if (card.dataset.product) return card.dataset.product;
    const name = card.querySelector("h3")?.textContent || "";
    return Object.keys(DRAWN).find((id) => DRAWN[id].test(name)) || "macbook";
  };
  /* A picture box takes its whole tile, and the map puts the product's own picture in the middle of it.
     A name without a picture keeps the grey box, with the reason where there is room: never another product's picture. */
  const pose = (box, product, room) => {
    if (!box) return;
    box.dataset.picture = product.id;
    if (ITEMS[product.id]) return Object.assign(box.style, { inset: "0", inlineSize: "auto", blockSize: "auto", maxWidth: "none", placeSelf: "stretch", borderRadius: "inherit" });
    if (!room) return;
    box.textContent = t("لا توجد صورة لهذا المنتج في العرض", "The demo has no picture of this product");
    box.setAttribute("aria-label", box.textContent);
    Object.assign(box.style, { display: "grid", placeItems: "center", padding: "16px", boxSizing: "border-box", color: "#43414f", fontSize: "16px", lineHeight: "24px", textAlign: "center" });
  };
  /* The product of this page. Each history entry remembers its own, so that Back shows what was there. */
  let shown;
  const remembered = (key, fallback) => {
    const value = history.state?.[key] ?? demo.read()[key] ?? fallback;
    history.replaceState({ ...history.state, [key]: value }, "");
    demo.save({ [key]: value });
    if (key === "product") shown = value;
    return value;
  };
  /* The product that the page shows is the one that goes into the basket, whatever was opened after it. */
  const current = () => make(shown ?? demo.read().product);
  /* Back and Forward may stay on this page, or bring it back from the browser's memory as it was. */
  const sameProduct = () => {
    if (!shown) return;
    const wanted = history.state?.product ?? shown;
    demo.save({ product: wanted });
    if (wanted !== shown) location.reload();
  };
  addEventListener("popstate", sameProduct);
  const openProduct = (card) => {
    const product = identify(card);
    demo.save({ product, photo: null });
    /* From one product to another the address stays the same, and the browser would show the old entry again. */
    if (demo.address("W022") === location.pathname + location.search) history.pushState({ product }, "");
  };

  /* ---------- Basket and favourites ---------- */
  const items = () => demo.read().basket || [];
  const count = () => items().reduce((sum, item) => sum + (item.qty || 1), 0);
  const cartFrame = () => (count() ? "W036" : "W008");
  const paint = () => {
    const cart = $('.store-header [data-label="cart"]');
    if (!cart) return;
    const badge = cart.querySelector(".badge");
    if (badge) badge.textContent = String(count());
    cart.setAttribute("aria-label", t("السلة، ", "Basket, ") + count());
  };
  let timer;
  const say = (text) => {
    let note = $("#demo-toast");
    if (!note) {
      note = node("p");
      note.id = "demo-toast";
      note.setAttribute("role", "status");
      Object.assign(note.style, { position: "fixed", insetInline: "16px", bottom: "72px", width: "fit-content", maxWidth: "calc(100vw - 32px)", margin: "0 auto", padding: "10px 20px", borderRadius: "12px", background: "#161524", color: "#fff", font: "14px/21px sans-serif", fontFamily: "inherit", textAlign: "center", zIndex: "2147482000", pointerEvents: "none" });
    }
    /* A modal box hides everything behind it, so the message goes inside it. */
    (all("dialog[open]").pop() || document.body).append(note);
    note.textContent = text;
    note.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { note.hidden = true; }, 3500);
  };
  /* Only the MacBook page draws a size and a colour. The basket has one row per product, so two different choices share the name without either. */
  const COLOURS = { silver: ["فضي", "Silver"], midnight: ["منتصف الليل", "Midnight"], sky: ["أزرق سماوي", "Sky blue"], star: ["ضوء النجوم", "Starlight"] };
  const choice = () => ({ size: "256", colour: "silver", ...demo.read().choice });
  const PLAIN = ["ماك بوك إير 13 بوصة من آبل بشريحة M4", "Apple MacBook Air 13-inch with M4 chip"];
  const chosenName = ({ size, colour } = choice()) => [`${PLAIN[0]}\u200f، ${size} جيجابايت، ${COLOURS[colour][0]}`, `${PLAIN[1]}, ${size} GB, ${COLOURS[colour][1]}`];
  const chooserButtons = () => all(".summary .choice, main .options .option");
  const valueOf = (button) => {
    const dot = button.querySelector(".dot");
    return dot ? { colour: Object.keys(COLOURS).find((id) => dot.classList.contains(`dot-${id}`)) } : { size: button.textContent.match(/\d+/)[0] };
  };
  const showChoice = () => {
    const now = choice();
    for (const button of chooserButtons()) {
      const [[key, value]] = Object.entries(valueOf(button));
      button.setAttribute("aria-pressed", String(now[key] === value));
    }
    describe(now);
  };
  /* The design's text is about a 15-inch, opened, midnight laptop. It says what the title, the price and the choices say. */
  const describe = ({ size, colour }) => {
    const [first, second] = all("#view-about .prose p");
    const facts = $("#view-about .dots-list")?.children;
    if (!facts || facts.length < 8) return;
    const change = (element, ...pairs) => { element.textContent = pairs.reduce((text, [from, to]) => text.replace(from, to), element.textContent); };
    change(first, ["this Open Box Apple MacBook Air 15-inch", "this Apple MacBook Air 13-inch"], ["15 بوصة المفتوح،", "13 بوصة،"], [" (MW1L3LL/A)", ""]);
    change(second, ["integrated 10-core graphics", "integrated 8-core graphics"], ["ورسومات مدمجة ذات 10 أنوية", "ورسومات مدمجة ذات 8 أنوية"]);
    const says = {
      0: ["Apple MacBook Air 13 بوصة (طراز 2025)", "Apple MacBook Air 13-inch (2025 model)"],
      1: ["مدعوم بشريحة Apple M4 (معالج 10 أنوية ومعالج رسومات 8 أنوية)", "Powered by Apple M4 chip (10-core CPU, 8-core GPU)"],
      3: [`قرص صلب SSD بسعة ${size} جيجابايت`, `${size}GB solid state drive (SSD)`],
      4: ["شاشة Liquid Retina بحجم 13.6 بوصة (2560 × 1664)", "13.6-inch Liquid Retina display (2560 × 1664)"],
      5: [`اللون: ${COLOURS[colour][0]}`, `Colour: ${COLOURS[colour][1]}`],
      7: ["حالة المنتج: جديد.", "Item condition: New."],
    };
    for (const [place, words] of Object.entries(says)) facts[place].textContent = pick(words);
  };
  const choose = (button) => { demo.save({ choice: { ...choice(), ...valueOf(button) } }); showChoice(); };
  const add = (id, qty = 1) => {
    const basket = items().map((item) => ({ ...item }));
    const found = basket.find((item) => item.id === id);
    const [ar, en] = id === "macbook" ? chosenName() : [];
    if (found) {
      found.qty += qty;
      if (en && found.name?.en !== en) found.name = { ar: PLAIN[0], en: PLAIN[1] };
    } else {
      /* The shape the basket and checkout pages read: the name in both languages and the price in US dollars. */
      const product = make(id);
      basket.push({ id, qty, name: { ar: ar || product.name[0], en: en || product.name[1] }, price: Math.round((product.price / 3.75) * 100) / 100 });
    }
    demo.save({ basket });
    paint();
  };
  const buy = () => add(current().id, quantity());
  const addCard = (button) => {
    add(identify(button.closest(".card")));
    say(t("أُضيف إلى السلة", "Added to the basket"));
  };
  const showHeart = (button, on) => {
    button.setAttribute("aria-pressed", String(on));
    const heart = button.querySelector("svg");
    if (heart) { heart.style.fill = on ? "#5b2fd0" : ""; heart.style.stroke = on ? "#5b2fd0" : ""; }
    /* The specification and comparison pages draw an outline that takes only the colour of its words. */
    const shape = heart?.querySelector('use[href="#i-heart"], use[href="#i-heart-fill"][data-outline]');
    if (!shape || !$("#i-heart-fill")) return;
    shape.dataset.outline = "";
    shape.setAttribute("href", on ? "#i-heart-fill" : "#i-heart");
    button.style.color = on ? "#5b2fd0" : "";
  };
  const keep = (id, on = true) => {
    const wish = new Set(demo.read().wish || []);
    if (on) wish.add(id); else wish.delete(id);
    demo.save({ wish: [...wish] });
  };
  const favourite = (button, id = identify(button.closest(".card"))) => {
    const on = button.getAttribute("aria-pressed") !== "true";
    keep(id, on);
    showHeart(button, on);
  };
  const quantity = () => Number($(".stepper span")?.textContent) || 1;
  const step = (button) => {
    const value = button.closest(".stepper").querySelector("span");
    const more = button === button.parentElement.lastElementChild;
    value.textContent = String(Math.min(120, Math.max(1, Number(value.textContent) + (more ? 1 : -1))));
    lowest();
  };
  /* One piece is the least, so the minus is off there. The rule of the stepper leaves out what is marked. */
  const lowest = () => {
    const less = $(".summary .stepper .step");
    if (!less) return;
    less.disabled = quantity() === 1;
    less.toggleAttribute("data-end", less.disabled);
    less.removeAttribute("aria-describedby");
  };

  /* ---------- Cards ---------- */
  /* Drawn cards word the same product differently. They say what the product page and basket say. */
  const agree = (card, heading) => {
    if (!DRAWN[card.dataset.product]) return;
    const product = make(card.dataset.product);
    heading.textContent = pick(product.name);
    const was = card.querySelector(".prices s, .was");
    if (was) {
      was.hidden = !product.was;
      const amount = was.querySelector("bdi");
      if (was.matches(".was")) amount.textContent = product.was ? sar(product.was) : "";
      else if (product.was) was.replaceChildren(amount, ` ${product.was.toFixed(2)}`);
      /* Both prices of a card in one order. */
      if (was.matches(".was")) setTextIn(card, ".now bdi", sar(product.price));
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
      /* Other boxes of the pages are called cards too; only a product card has these buttons. */
      if (!card.querySelector(".add, .like, .fav")) continue;
      const heading = card.querySelector("h3");
      if (!card.dataset.product) {
        card.dataset.product = identify(card);
        if (heading) agree(card, heading);
      }
      const heart = card.querySelector(".like, .fav");
      if (heart && wished.has(identify(card))) showHeart(heart, true);
      if (heart) { heart.disabled = false; heart.removeAttribute("aria-describedby"); }
      if (!heading || heading.querySelector("a.demo-product")) continue;
      const link = document.createElement("a");
      link.className = "demo-product";
      link.href = demo.address("W022");
      link.append(...heading.childNodes);
      Object.assign(link.style, { color: "inherit", textDecoration: "none", display: "block" });
      heading.append(link);
      const picture = card.querySelector(".card-art, .shot");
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
  /* Fills the store page and names the frame that shows it. */
  const collect = (title, ids, store) => { demo.save({ coll: { title, ids, store }, filters: {} }); return "W034"; };
  const openStore = (store) => (store === "apple" ? "W033" : collect(STORES[store], LIST.filter((id) => make(id).store === store), store));
  const allStores = () => box(t("جميع المتاجر", "All stores"), (dialog) => {
    node("p", t("متاجر تجريبية.", "Sample stores."), dialog);
    for (const [store, name] of Object.entries(STORES)) button(dialog, pick(name), () => demo.go(openStore(store)), true);
  });
  const wishlist = () => box(t("المفضلة", "Favourites"), (dialog) => {
    const ids = demo.read().wish || [];
    if (!ids.length) node("p", t("لا توجد منتجات في المفضلة بعد.", "You have no favourites yet."), dialog);
    for (const id of ids) {
      const product = make(id);
      const line = button(dialog, `${pick(product.name)} · ${sar(product.price)}`, () => { demo.save({ product: id }); demo.go("W022"); }, true);
      Object.assign(line.style, { display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: "8px 12px", textAlign: "start" });
      const picture = node("span");
      Object.assign(picture.style, { flex: "none", width: "56px", height: "56px", borderRadius: "8px", background: "#e9ebf0" });
      picture.dataset.picture = id;
      line.prepend(picture);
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
  /* The strip under the product picture: the chosen small picture goes large. */
  /* The large photo follows the small one. The map holds a sharp picture for each, and paints when something is added. */
  const showPhoto = (main, small) => {
    const key = small?.dataset.artKey?.split("@")[0];
    if (!key) return;
    if (key === "p004") delete main.dataset.view;
    else main.dataset.view = key;
    main.append("");
  };
  const choosePicture = (control) => {
    const strip = control.closest(".strip");
    const thumbs = all(".thumb", strip);
    const now = Number(strip.dataset.photo || 0);
    const next = control.matches(".thumb") ? thumbs.indexOf(control) : (now + 1) % thumbs.length;
    strip.dataset.photo = String(next);
    thumbs.forEach((thumb, place) => {
      thumb.classList.toggle("current", place === next);
      thumb.setAttribute("aria-pressed", String(place === next));
    });
    const main = $(".gallery .main-photo, .gallery .photo");
    if (!main) return;
    main.setAttribute("aria-label", thumbs[next].getAttribute("aria-label"));
    /* Without the design's pictures there is only the highlight. */
    showPhoto(main, thumbs[next].querySelector(".ph"));
    demo.save({ photo: photoKey(thumbs[next].querySelector(".ph")) });
  };
  const photoKey = (small) => small?.dataset.artKey?.split("@")[0] ?? null;
  /* The photo that was chosen stays the large one on the other tabs of the product and in the window that enlarges it.
     The small pictures get their keys when they have loaded. */
  const samePhoto = (tries = 50) => {
    const key = demo.read().photo;
    if (!key || key === "p004") return;
    const small = all(demo.frame === "W027" ? ".viewer-list .ph" : ".strip .thumb .ph").find((picture) => photoKey(picture) === key);
    if (small) small.closest("button").click();
    else if (tries) setTimeout(() => samePhoto(tries - 1), 100);
  };
  /* Arrows move the cards along by one, so they work at every width. */
  const turn = (arrow) => {
    const list = arrow.closest("section").querySelector("ul");
    const first = arrow === arrow.parentElement.firstElementChild;
    const faded = list.querySelector(":scope > .fade");
    /* Else a phone scrolls along with the card that moved, and the arrow slips away from the finger. */
    list.style.overflowAnchor = "none";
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

  /* ---------- Topics and searches: what a category, brand, banner or typed word opens ---------- */
  /* Letters that people write in more than one way, and the article, make no difference to a search. */
  const plain = (text) => text.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/تي شيرت/g, "تيشيرت").replace(/(^|\s)ال(?=\S{2})/g, "$1");
  const parts = Object.fromEntries(LIST.map((id) => { const p = make(id); return [id, plain([...p.name, p.words, p.brand, ...BRANDS[p.brand]].join(" ")).split(/[\s،,:]+/)]; }));
  const has = (id, word) => parts[id].some((part) => part.startsWith(word));
  /* Shows the results of a topic or search. Nothing found has a page of its own. */
  const found = (title, ids) => {
    if (!ids.length) { demo.save({ query: pick(title) }); return "W032"; }
    demo.save({ search: { title, ids }, filters: {} });
    return "W031";
  };
  /* Names on the pages: [Arabic, English, the word that finds its products]. Without a word, or without a product, there are no results. */
  const TOPICS = [
    ["الحلويات والتسالي", "Sweets and snacks", "snack"], ["الألبان", "Dairy", "dairy"], ["أطعمة مجمدة", "Frozen food", "frozen"], ["فواكه وخضروات", "Fruit and vegetables", "fruit"],
    ["إلكترونيات", "Electronics", "electronics"], ["رعاية الطفل", "Child care", "baby"], ["الرعاية المنزلية", "Home care", "homecare"],
    ["تي شيرت", "T-shirts", "clothes"], ["قميص", "Shirts", "clothes"], ["الكترونيات", "Electronics", "electronics"], ["حقيبة", "Bags", "bag"],
    ["إكسسوارات", "Accessories", "accessory"], ["جاكيت", "Jackets", "clothes"], ["فستان", "Dresses"], ["سروال", "Trousers"],
    ["سامسونج", "Samsung", "samsung"], ["إتش بي", "HP", "hp"], ["شاومي", "Xiaomi", "xiaomi"], ["فوجي فيلم", "Fujifilm", "fujifilm"], ["لينوفو", "Lenovo", "lenovo"], ["سوني", "Sony", "sony"], ["Dell", "Dell", "dell"], ["أسوس", "Asus", "asus"], ["كانون", "Canon", "canon"],
    ["Cables", "Cables", "cable"], ["Power Banks", "Power Banks", "powerbank"], ["Chargers", "Chargers", "charger"], ["Phone Cases", "Phone Cases", "case"], ["Storage", "Storage", "storage"], ["Keyboards", "Keyboards", "keyboard"], ["Monitors", "Monitors", "monitor"], ["Desktops", "Desktops", "desktop"], ["Laptops", "Laptops", "laptop"],
    ["Lenses", "Lenses", "lens"], ["Action Cam", "Action Cam", "actioncam"], ["Tripods", "Tripods", "tripod"], ["Mirrorless", "Mirrorless", "mirrorless"], ["DSLR", "DSLR", "dslr"], ["Gaming Chairs", "Gaming Chairs", "gamingchair"], ["VR Gear", "VR Gear", "vr"], ["Headsets", "Headsets", "headset"], ["Controllers", "Controllers", "controller"], ["Consoles", "Consoles", "console"],
    ["العطور", "Perfumes", "perfume"], ["الساعات", "Watches", "watch"],
  ];
  const topic = (words) => {
    const [ar, en, word] = TOPICS.find((names) => names.includes(words)) || [words, words];
    return found([ar, en], word ? LIST.filter((id) => has(id, word)) : []);
  };
  /* The products that carry every word of a search, else its noun (last in English, first in Arabic), else any of its words. */
  const searchList = (query) => {
    const words = plain(query).split(/\s+/).filter((word) => word.length > 1 && !/^(for|and|the|with|من|مع|في)$/.test(word)).map((word) => word.replace(/(..)s$/, "$1"));
    const noun = words[/[a-z]/i.test(query) ? words.length - 1 : 0];
    const tests = words.length ? [(id) => words.every((word) => has(id, word)), (id) => has(id, noun), (id) => words.some((word) => has(id, word))] : [];
    return tests.map((test) => LIST.filter(test)).find((ids) => ids.length) || [];
  };
  const search = (words) => {
    const query = words.trim();
    if (!query) return "";
    demo.save({ query, searched: true });
    return found([query, query], searchList(query));
  };
  const deals = () => found(["عروض اليوم", "Today's offers"], LIST.filter((id) => make(id).off));
  /* The general list of the results page: everything the sample catalogue holds. */
  const EVERYTHING = () => ({ title: ["جميع المنتجات", "All products"], ids: LIST });
  const IPHONES = [["مجموعة آيفون", "iPhone collection"], LIST.filter((id) => has(id, "phone")), "apple"];

  /* W006 suggests what the typed words find, and the store that sells it. Before anything is typed the design's own examples stand. */
  const HANDLES = { apple: "@apple", market: "@souqakmarket", furniture: "@alsultanfurniture", bags: "@zarabags" };
  const suggest = (query) => {
    if (!query) return;
    const ids = searchList(query);
    const names = [...new Set(ids.map((id) => pick(make(id).name).split(/\u200f?[،,]/)[0]))];
    all("#search-panel .products .row").forEach((row, i) => {
      const name = names[i] ?? (i ? "" : query);
      row.hidden = !name;
      row.style.display = name ? "" : "none";
      setTextIn(row, ".label", name);
    });
    const store = $("#search-panel .store");
    store.parentElement.style.display = ids.length ? "" : "none";
    if (!ids.length) return;
    store.dataset.store = make(ids[0]).store;
    setText("#store-name", pick(STORES[store.dataset.store]));
    setText("#search-panel .store-handle bdi", HANDLES[store.dataset.store]);
  };
  const searchBox = (frame) => {
    const input = $(".search-field input");
    if (!input) return;
    input.readOnly = false;
    if (frame === "W006") { input.value = demo.read().query || ""; suggest(input.value.trim()); }
    input.focus({ preventScroll: true });
    let wait;
    input.addEventListener("input", () => {
      clearTimeout(wait);
      const query = input.value.trim();
      demo.save({ query });
      if (demo.frame === "W006") suggest(query);
      else if (query) wait = setTimeout(() => demo.go("W006"), 900);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      clearTimeout(wait);
      const to = search(input.value);
      if (to) demo.go(to);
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
  addEventListener("pageshow", (event) => { if (event.persisted) { sameProduct(); paint(); } });

  /* ---------- Product pages ---------- */
  const lines = (parent, ...texts) => { parent.replaceChildren(); for (const text of texts) node("p", text, parent); };
  const sampleLines = (product) => [
    t(`نص تجريبي عن ${product.name[0]}.`, `Sample text about ${product.name[1]}.`),
    t("يعرض هذا القسم شكل الصفحة فقط، ولا يصف منتجًا حقيقيًا.", "This section only shows the shape of the page. It does not describe a real product."),
  ];
  /* The design has one picture of every product but the MacBook, so there is nothing to choose from. */
  const onePicture = (product) => {
    pose($(".gallery .main-photo, .gallery .photo"), product, true);
    pose($("#viewer-photo"), product, true);
    hide(".strip, .viewer-list, .viewer-step");
    const viewer = $(".viewer-body");
    if (viewer) viewer.style.gridTemplateColumns = "minmax(0, 1fr)";
    setText("#viewer-title", t("معرض الصور", "Gallery"));
  };
  const productPage = () => {
    const product = current();
    /* Says which product the drawn page shows, so that a picture can be chosen for it. */
    const around = $(".summary")?.parentElement;
    if (around) around.dataset.product = product.id;
    const share = $("#share-url");
    if (share) share.value = `https://souqak.example/${product.id === "macbook" ? "macbook-2343" : "sample-product"}`;
    /* The MacBook stays as it is drawn. */
    if (product.id === "macbook") {
      showChoice();
      /* The page's own script marks the chosen photo first. */
      $("#viewer")?.addEventListener("click", () => setTimeout(() => showPhoto($("#viewer-photo"), $(".viewer-list [aria-current] .ph")), 0));
      samePhoto();
      return;
    }
    const name = pick(product.name);
    setText(".summary .title", name);
    onePicture(product);
    setText(".summary .price strong bdi", sar(product.price));
    setText(".summary .price s bdi", product.was ? sar(product.was) : "");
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
    if (product.store !== "apple") $(".shop .box")?.setAttribute("data-store", product.store);
    setText(".shop-about", t("وصف تجريبي للمتجر.", "Sample store description."));
    for (const words of all(".review .words")) words.textContent = t(`مراجعة تجريبية: ${product.name[0]} يطابق الوصف.`, `Sample review: ${product.name[1]} matches its description.`);
    hide(".review .chips");
    for (const text of all(".folds .fold-text")) lines(text, t("تنبيه تجريبي. لا يصف منتجًا حقيقيًا.", "Sample warning. It does not describe a real product."));
  };
  const sortReviews = (control) => {
    const list = $(".review-list");
    const byStars = control === control.parentElement.querySelector(".pick");
    /* The page opens with the newest first, so the first press of that button turns the order round. */
    const again = (list.dataset.by ?? "day") === (byStars ? "stars" : "day");
    list.dataset.by = byStars ? "stars" : "day";
    const day = (item) => Number(item.querySelector(".who-line span").textContent.match(/\d+/)?.[0] || 0);
    const stars = (item) => Number(item.querySelector(".who-score bdi").textContent);
    const down = again !== (control.dataset.down !== "0");
    control.dataset.down = down ? "1" : "0";
    const value = byStars ? stars : day;
    list.append(...[...list.children].sort((a, b) => (down ? value(b) - value(a) : value(a) - value(b))));
    control.querySelector("span").textContent = byStars
      ? down ? t("نجمة التقييم: الأعلى", "Star rating: highest") : t("نجمة التقييم: الأقل", "Star rating: lowest")
      : down ? t("ترتيب حسب: الأحدث", "Sort by: Newest") : t("ترتيب حسب: الأقدم", "Sort by: Oldest");
  };
  /* W023: the design draws the MacBook's tables. Any other product shows what the demo knows about it, and no invented specification. */
  const specifications = () => {
    const groups = $("#groups");
    const product = current();
    if (!groups || product.id === "macbook") return;
    const section = node("section");
    const heading = node("h2", t("المنتج", "Product"), section);
    heading.id = "group-1";
    const table = node("table", "", section);
    table.setAttribute("aria-labelledby", "group-1");
    const body = table.createTBody();
    for (const [label, value] of [
      [t("اسم المنتج", "Product name"), pick(product.name)],
      [t("السعر", "Price"), ownPrice(product)],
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
    const table = $("table.compare");
    const chosen = current();
    /* The MacBook comparison stays as it is drawn. */
    if (!table || chosen.id === "macbook") return;
    /* Beside products of its own kind, else of its own store. */
    const near = (same) => LIST.filter((id) => id !== chosen.id && same(make(id)));
    const others = new Set([...near((p) => p.words.split(" ")[0] === chosen.words.split(" ")[0]), ...near((p) => p.store === chosen.store), ...near(() => true)]);
    const three = [chosen, ...[...others].slice(0, 2).map(make)];
    all("thead .names th bdi", table).forEach((name, index) => { name.textContent = pick(three[index].name); });
    all("thead .pictures .ph", table).forEach((box, index) => pose(box, three[index]));
    const body = table.tBodies[0];
    body.replaceChildren();
    for (const [label, value] of [
      [t("السعر", "Price"), (product) => sar(product.price)],
      [t("التقييم", "Rating"), (product) => String(product.rating)],
      [t("المباع", "Sold"), (product) => String(product.sold)],
      [t("المتجر", "Store"), (product) => pick(STORES[product.store])],
    ]) {
      const row = body.insertRow();
      row.setAttribute("role", "row");
      const head = node("th", "", row);
      head.scope = "row";
      head.setAttribute("role", "rowheader");
      node("bdi", label, head);
      for (const product of three) {
        const cell = row.insertCell();
        cell.setAttribute("role", "cell");
        cell.dataset.name = cell.dataset.enName = pick(product.name);
        node("bdi", value(product), cell);
      }
    }
  };
  /* W028: the box "added to your basket", over the product page. */
  /* The design draws the page behind the box in English only. */
  const BEHIND = {
    "5% OFF": "خصم 5%", "Silver color": "لون فضي", About: "حول", Specs: "المواصفات", Reviews: "المراجعات", Warnings: "تحذيرات", Compare: "قارن",
    "On brand": "علامة موثوقة", "No.2 on electronics": "رقم 2 في الإلكترونيات", "(3,171 sold)": "(3,171 مباعة)", "Hard Drive": "قرص صلب", "Color options": "خيارات الألوان",
    Midnight: "منتصف الليل", Silver: "فضي", "Sky Blue": "أزرق سماوي", Starlight: "ضوء النجوم", "120 items in stock": "120 عنصر في المخزون",
    "Buy it now": "اشتري الآن", "Add to cart": "أضف إلى السلة", "Product insights": "رؤى المنتج", "Popular choice": "اختيار شائع", "Shoppers love this product": "المتسوقون يحبون هذا المنتج",
    "Trending item": "منتج رائج", "Units sold this week.": "وحدة بيعت هذا الأسبوع.", "Add to favourites": "أضف إلى المفضلة", Share: "مشاركة", "Enlarge image": "تكبير الصورة",
    "Decrease quantity": "إنقاص الكمية", "Increase quantity": "زيادة الكمية", "Next images": "الصور التالية", "Product photo: MacBook Air": "صورة المنتج: ماك بوك إير",
  };
  const arabicBehind = () => {
    const page = $("main.product-en");
    if (lang === "en" || !page) return;
    page.lang = "ar";
    page.dir = "rtl";
    const say = (text) => BEHIND[text.trim()] ?? text.replace(/^(\d+) GB\s+\((.*)\)$/, "$1 جيجا (\u2066$2\u2069)").replace(/^Product image (\d)$/, "صورة المنتج $1");
    const texts = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) if (texts.currentNode.data.trim()) texts.currentNode.data = say(texts.currentNode.data);
    for (const element of all("[aria-label]", page)) element.setAttribute("aria-label", say(element.getAttribute("aria-label")));
    setText("main .details .name", $("#added .item-name").textContent.replace(/ - [^-]*$/, ""));
  };
  const feedback = () => {
    arabicBehind();
    hide("#buy-reason, #added-reason, #gallery-reason");
    free("main .add-cart, main .buy-now, #added .go");
    const product = current();
    for (const around of all("main, #added .item")) around.dataset.product = product.id;
    /* The box says the same price as the product page, for the MacBook too. */
    setText("#added .item-price", ownPrice(product));
    if (product.id === "macbook") {
      showChoice();
      const { size, colour } = choice();
      /* The design's own words name 256 GB in silver. */
      if (size !== "256" || colour !== "silver") setText("#added .item-name", pick(chosenName()));
      return;
    }
    const name = pick(product.name);
    onePicture(product);
    pose($("#added .shot .ph"), product);
    setText("main .details .name", name);
    setText("main .details .price strong", sar(product.price));
    setText("main .details .price s", product.was ? sar(product.was) : "");
    hide("main .details .options, main .details .options + .label, main .media .discount");
    all("main .details .label").slice(0, 2).forEach((label) => { label.hidden = true; });
    setText("#added .item-name", name);
  };
  const branches = () => {
    free(".map-tools button, .finder input, .directions");
    hide("#acts-reason, #arrivals-reason");
    for (const control of all(".map-tools button")) {
      control.addEventListener("click", () => {
        if (/layers|طبقات/i.test(demo.label(control))) {
          const on = control.getAttribute("aria-pressed") !== "true";
          control.setAttribute("aria-pressed", String(on));
          say(on ? t("طبقة تجريبية مفعّلة.", "Sample layer on.") : t("الطبقة التجريبية متوقفة.", "Sample layer off."));
        } else say(t("الخريطة التجريبية في المنتصف.", "The sample map is centred."));
      });
    }
    const search = $(".finder input");
    search?.addEventListener("input", () => {
      const words = search.value.trim().toLowerCase();
      const card = $("#branch").closest("article");
      card.hidden = !!words && !card.textContent.toLowerCase().includes(words);
      if (card.hidden) say(t("لا يوجد فرع تجريبي بهذا الاسم.", "No sample branch by that name."));
    });
    /* The two neighbour cards draw the same words without a button. */
    $("button.directions")?.addEventListener("click", () => say(t("اتجاهات تجريبية: لم تُفتح خريطة حقيقية.", "Sample directions: no real map was opened.")));
  };

  /* ---------- Results (W031) and store collection (W034) ---------- */
  const SPEEDS = [["اليوم", "Today"], ["غداً", "Tomorrow"], ["بضعة أيام", "A few days"], ["في أي وقت", "Any time"]];
  const SORTS = [["ترتيب حسب: الموصى به", "Sort by: Recommended"], ["ترتيب حسب: الأقل سعرًا", "Sort by: Price, low to high"], ["ترتيب حسب: الأعلى سعرًا", "Sort by: Price, high to low"], ["ترتيب حسب: الأعلى تقييمًا", "Sort by: Highest rated"]];
  const CATEGORIES = [["ماك بوك", "MacBook", "laptop"], ["آي ماك", "iMac", "imac"], ["آيباد", "iPad", "ipad"], ["آيفون", "iPhone", "phone"], ["أبل تي في والمنزل", "Apple TV and Home", "tv"], ["الإكسسوارات", "Accessories", "accessory"], ["إيربودز", "AirPods", "airpods"], ["ساعة أبل", "Apple Watch", "watch"]];
  const days = (product) => (product.sold % 3) + 1;
  const stocked = (product) => product.id !== "iphone12";
  const listing = () => {
    const found = $(".found");
    const cards = $(".found .cards");
    if (!found || !cards) return;
    const store = demo.frame === "W034";
    /* As many cards on a page as the design draws. */
    const perPage = store ? 9 : 18;
    const list = store ? remembered("coll", { title: IPHONES[0], ids: IPHONES[1], store: IPHONES[2] }) : remembered("search", EVERYTHING());
    let state = remembered("filters", {});
    /* Every card is a copy of a drawn one that has a sale badge. */
    const template = all(".card", cards).find((card) => card.querySelector(".sale"));
    const side = $(".side-body");
    const boxes = (name) => all(`input[name="${name}"]`, side);
    const SPECS = ["g5", "g6", "g7", "g8", "g9", "g10", "g11", "g12", "g13"];
    const BRAND_IDS = ["apple", "xiaomi", "hp", "samsung", "dell", "lenovo"];

    const tests = {
      price: (p, i) => [(x) => x < 500, (x) => x >= 500 && x <= 2500, (x) => x > 2500][i](p.price),
      spec: (p, text) => new RegExp(`(^|[^0-9A-Za-z])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^0-9A-Za-z])`, "i").test(`${p.words} `),
    };
    /* Every filter except the named one, so that each option can show how many it would give. */
    const passes = (p, skip) => {
      const on = (key) => key !== skip && state[key] !== undefined && state[key] !== "" && !(Array.isArray(state[key]) && !state[key].length);
      if (on("price") && !tests.price(p, state.price)) return false;
      if (on("min") && p.price < state.min) return false;
      if (on("max") && p.price > state.max) return false;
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
      const item = template.cloneNode(true);
      item.dataset.product = id;
      const art = item.querySelector(".card-art .art");
      art.className = "art";
      pose(art, product);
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
      item.querySelector(".now bdi").textContent = sar(product.price);
      const was = item.querySelector(".was");
      was.hidden = !product.was;
      was.querySelector("bdi").textContent = product.was ? sar(product.was) : "";
      if (product.off) setTextIn(item, ".sale span", t(`خصم ${product.off}%`, `${product.off}% off`));
      else item.querySelector(".sale").remove();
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
    /* Arabic has its own word for one, for two, for 3 to 10, and for more. One and two need no number. */
    const amountOf = (n) => {
      if (demo.lang === "en") return [String(n), n === 1 ? "product for" : "products for"];
      if (n === 1) return ["منتج واحد", "لنتائج"];
      if (n === 2) return ["منتجان", "لنتائج"];
      return [String(n), n >= 3 && n <= 10 ? "منتجات لنتائج" : n ? "منتجًا لنتائج" : "منتج لنتائج"];
    };
    const pages = $(".pages");
    const [previous, next] = all(".step", pages);
    let total = 1;
    const draw = () => {
      const ids = list.ids.filter((id) => passes(make(id)));
      const by = [null, (a, b) => a.price - b.price, (a, b) => b.price - a.price, (a, b) => b.rating - a.rating][state.sort || 0];
      if (by) ids.sort((a, b) => by(make(a), make(b)));
      if (state.trend) ids.sort((a, b) => make(b).sold - make(a).sold);
      total = Math.max(1, Math.ceil(ids.length / perPage));
      const page = Math.min(state.page || 1, total);
      cards.replaceChildren(...ids.slice((page - 1) * perPage, page * perPage).map(card));
      linkCards(cards);
      empty.hidden = ids.length > 0;
      pages.hidden = ids.length === 0;
      pages.style.display = ids.length ? "" : "none";
      const [amount, noun] = amountOf(ids.length);
      setText(".count strong", amount);
      setText(".count strong + span > span", noun);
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
    hide("#why-filter, #why-spec, #why-tools, #why-foot");
    /* This note is also what holds the place between Previous and the numbers, so only its words go. */
    setText("#why-pages", "");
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
    const further = [...new Set(LIST.map((id) => make(id).brand))].filter((id) => !BRAND_IDS.includes(id));
    const allBrands = () => {
      for (const id of further) {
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
      more.textContent = t(`عرض الكل ${BRAND_IDS.length + further.length}`, `View all ${BRAND_IDS.length + further.length}`);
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
      const line = speed.querySelector("svg");
      line.addEventListener("click", (event) => {
        const { left, width } = line.getBoundingClientRect();
        const along = (event.clientX - left) / width;
        set(1 + Math.round((lang === "ar" ? 1 - along : along) * 3));
      });
      const show = (level) => {
        speed.setAttribute("aria-valuenow", String(level));
        speed.setAttribute("aria-valuetext", pick(SPEEDS[level - 1]));
        words.forEach((word, i) => { word.style.fontWeight = i === level - 1 ? "700" : ""; word.style.color = i === level - 1 ? "#4b2fb8" : ""; });
        /* The line of the design with its large dot at the chosen speed: coloured from "Today" to there. */
        const at = [274, 183, 98.5, 6];
        const part = (from, to) => at.slice(from, to).map((x, i) => `M${at[from + i + 1] + 9} 8H${x - 9}`).join("") || "M0 0";
        line.querySelector(".line.on").setAttribute("d", part(0, level - 1));
        line.querySelector(".line.off").setAttribute("d", part(level - 1, 3));
        all("circle", line).reverse().forEach((dot, i) => { dot.setAttribute("r", i === level - 1 ? "7" : "5"); dot.setAttribute("class", i < level ? "on" : "off"); });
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
    /* The iPhone collection keeps its drawn words and banner. Any other list shows its first product there. */
    if (store && list.title[1] !== IPHONES[0][1]) {
      setText("#col-title", pick(list.title));
      setText(".collection nav [aria-current]", pick(list.title));
      setText("#col-title + p", t("منتجات تجريبية من متجر تجريبي.", "Sample products from a sample store."));
      $(".collection-art").dataset.picture = list.ids[0];
      if (list.store && list.store !== "apple") hide(".collection nav a");
    } else if (!store) setText("main > h1 span", t(`نتائج: ${pick(list.title)}`, `Results: ${pick(list.title)}`));
    draw();
  };

  /* The gallery draws smaller stand-ins for some pictures, and hides them on phones. With the pictures in, the boxes take
     the size and place of the design. Two cuts end at the tile's left edge, so the English page mirrors them.
     The pages allow no inline style, so the rules go in a sheet of their own. */
  const pictureBoxes = () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      .thumbs li:nth-child(${demo.frame === "W028" ? 5 : 3}) > .thumb > .ph, .viewer-list li:nth-child(5) > button > .ph { inline-size: 100%; block-size: 100%; border-radius: inherit; }
      .rest .art.handset, .rest .art.case { block-size: auto; border-radius: 0; }
      #edge { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
      .rest .art.handset { inline-size: 64.7%; aspect-ratio: 398 / 409; max-inline-size: 199px; }
      .rest .art.case { inline-size: 93.5%; aspect-ratio: 819 / 476; }
      [dir="ltr"] .rest :is(.art.handset, .art.case, .art.cable) { transform: scaleX(-1); }
      [dir="rtl"].product-en .discount, [dir="rtl"].product-en .colour-label { left: auto; right: 24px; }
      [dir="rtl"].product-en .tools { right: auto; left: 24px; }
      [dir="rtl"].product-en .next { right: auto; left: 0; }
      [dir="rtl"].product-en .next svg { transform: scaleX(-1); }
      [dir="rtl"].product-en .thumbs li:last-child::after { background: linear-gradient(to right, #fff 18%, #fff0); }
      [dir="rtl"].product-en .rank { padding: 0 26px 0 8px; border-radius: 100px 0 0 100px; }
      [dir="rtl"].product-en .rank .i { transform: scaleX(-1); }
      .stepper .step[data-end] { opacity: 0.4; cursor: default; }
      @media (min-width: 1101px) {
        .rest .watch { overflow: visible; }
        .rest .art.watches { inline-size: 109%; block-size: auto; aspect-ratio: 916 / 884; border-radius: 0; }
        .rest .art.cable { inline-size: 52.4%; block-size: 100%; inset-inline-end: 0; top: 0; border-radius: 0; }
        .rest .art.cable[data-art] { mask: linear-gradient(to left, #0000, #000 20%) !important; }
      }
      @media (max-width: 600px) {
        /* One row that scrolls sideways, instead of a second row that stops half-way. */
        .sections { display: flex; overflow-x: auto; scrollbar-width: none; }
        .sections li { flex: 1 0 auto; padding-inline: 12px; }
        .top-links { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
        .top-links span { flex: none; }
        .acts { flex-direction: row; }
        .acts .act svg { order: -1; }
        [dir="ltr"] h2.head { text-wrap: balance; }
      }
      @media (max-width: 1100px) {
        .banner { flex-direction: column; }
        .promo.phone-ad { min-height: 0; aspect-ratio: 1343 / 560; }
        #toast { bottom: 72px; }
        .banner > .phones { display: block; order: 1; position: relative; left: auto; top: auto; align-self: center; width: min(100% - 48px, 480px); height: auto; aspect-ratio: 1392 / 736; }
        .rest .perfume-banner, .rest .tile { display: flex; flex-direction: column; align-items: flex-start; }
        .rest :is(.art.bottle, .art.watches, .art.cable, .art.handset, .art.case) { display: block; position: relative; inset: auto; order: 1; block-size: auto; border-radius: 0; margin-block: 16px -32px; }
        .rest .art.bottle { inline-size: min(80%, 360px); aspect-ratio: 975 / 857; align-self: flex-end; }
        .rest .art.watches { inline-size: min(100%, 360px); aspect-ratio: 916 / 884; align-self: center; margin-block-end: 0; }
        .rest .art.cable { inline-size: calc(100% + 48px); aspect-ratio: 952 / 658; max-block-size: 330px; margin-inline: -24px; }
        .rest .art.cable[data-art] { mask: linear-gradient(#0000, #000 25%) !important; }
        .rest .art.handset, .rest .art.case { align-self: flex-end; margin-inline-end: -24px; }
        .rest .art.case { inline-size: min(100%, 410px); }
      }
    `);
    document.adoptedStyleSheets.push(sheet);
  };

  /* Small slips of the approved pages, each in one language only. */
  const mend = (frame) => {
    const main = $("main");
    if (lang === "en") {
      /* The other product words are in British spelling. */
      if (PRODUCT.includes(frame) || frame === "W028") {
        const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) if (/color/i.test(texts.currentNode.data)) texts.currentNode.data = texts.currentNode.data.replace(/\b([Cc])olor/g, "$1olour");
      }
      if (frame === "W001") for (const line of all("main [data-en]")) {
        if (/top-up card with the strongest week\.$/.test(line.textContent)) line.textContent = "A new top-up card with the strongest weekly offer.";
        if (/best-known/.test(line.textContent) && !line.children.length) line.textContent = line.textContent.replace("best-known", "best\u2011known");
      }
      if (frame === "W035") {
        setText(".slogan .spoken", "The future just got faster");
        setText(".slogan [aria-hidden]", "The future just got faster");
        setText(".acts .act:nth-child(2) span", "Chat with the manager");
      }
    } else {
      for (const words of all(".review .chip span, #groups td bdi")) if (words.textContent.trim() === "Silver") words.textContent = "فضي";
      /* A line that begins with a Latin name still reads from the right. */
      for (const words of all("table.compare td bdi")) if (/^eBay/.test(words.textContent)) words.dir = "rtl";
    }
    /* On a phone the row of tabs starts with the open one in the middle. */
    const open = $('.sections :is([aria-current], [aria-selected="true"])');
    if (open) {
      const [row, tab] = [open.closest(".sections"), open].map((element) => element.getBoundingClientRect());
      open.closest(".sections").scrollLeft += tab.left + tab.width / 2 - row.left - row.width / 2;
    }
  };

  /* What each page shows, filled in before the page's own demo rules run. */
  const fillPage = () => {
    const frame = demo.frame;
    if (demo.frames[frame]?.area !== "Website") return;
    pictureBoxes();
    /* The arrows move the stores along, so each keeps its own mark for its pictures and its button. */
    if (frame === "W001") all(".store-grid .store").forEach((store, i) => { store.dataset.store = ["apple", "market", "furniture", "bags"][i]; });
    if (PRODUCT.includes(frame)) { remembered("product", "macbook"); productPage(); lowest(); }
    if (frame === "W023") specifications();
    if (frame === "W026") comparison();
    if (frame === "W023" || frame === "W026") hide("#sections-reason, #show-reason, #gallery-reason, #shop-reason, #similar-reason, #buy-reason");
    if (frame === "W028") { remembered("product", "macbook"); feedback(); }
    if (frame === "W031" || frame === "W034") listing();
    /* The design repeats its first card, mostly out of sight. The second is another product of this store. */
    if (frame === "W033") {
      const card = $("#rail .card:nth-child(2)");
      const product = make("iphoneair");
      card.dataset.product = product.id;
      const art = card.querySelector(".art");
      art.className = "art";
      pose(art, product);
      card.querySelector("h3").textContent = pick(product.name);
      setTextIn(card, ".now bdi", sar(product.price));
      card.querySelector(".was").hidden = true;
      card.querySelector(".sale").remove();
    }
    /* The pictures that the store location page draws without a name are products of the lists. */
    if (frame === "W035") all(".products .product").forEach((card, i) => {
      card.dataset.product = ["sweatshirt", "chair", "perfume", "airpodspro", "airpodspro"][i % 5];
      pose(card.querySelector(".ph"), make(card.dataset.product));
    });
    /* A basket the person emptied, for example by paying, does not show the drawn sample items again. */
    if (frame === "W036" && demo.read().paid && !items().length) return location.replace(demo.address("W037"));
    /* Home, product and store pages. */
    free("#newsletter, #news, .subscribe-button, .news button");
    hide("#news-reason, #categories-note, #banner-note, #similar-reason, #shop-reason, #toast-reason, #share-note, #sort-reason, #all-reason, #why-cats, #why-store, #why-foot");
    hide("#r-stores, #r-deals, #r-month, #r-more, #r-perfume, #r-watch, #r-charger, #r-view");
    free(".stores-buttons button, .shop-actions button, .stores .round, .deals button, .month button, .more button, .tiles .cta, .perfume-banner button, .offers button, .banner-button, .similar button, .toast-go, .share-nets button");
    linkCards();
    mend(frame);
  };

  /* Every frame that shows product cards. The panels W002 to W010 lie over a home page without any. */
  const CARDS = ["W001", "W031", "W033", "W034", ...except(PRODUCT, "W027")];
  const word = (...patterns) => patterns;
  const tab = (from, to, name, ar, en) => ({ from: except(from, "W023", "W026", "W027"), setup: [uncover], on: `#tab-${name}`, to, name: `tab ${name} ${ar} ${en}` });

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
      { from: "W003", on: '#browse-panel [data-name]', text: word("Smartphones"), to: () => collect(...IPHONES) },
      { from: "W003", on: "#browse-panel [data-name]", to: (element) => topic(demo.label(element)) },
      { from: "W004", on: "#confirm-yes", run: () => { demo.save({ signedIn: false }); }, to: "W011" },
      { from: "W004", on: "#confirm-stay", back: true, to: "W001" },
      { from: "W008", on: "#cart-panel .close, #cart-panel .keep", back: true, to: "W001" },
      { from: "W009", on: "#notice-close", back: true, to: "W001" },

      /* Search */
      { from: "W007", on: "#search-panel .history .row .label", text: ["كعب عالي", "High heels"], run: (element) => { demo.save({ query: demo.label(element), searched: true }); }, to: "W032" },
      { from: SEARCH, on: "#search-panel .chips li, #search-panel .products .row, #search-panel .history .row .label", to: (element) => search(demo.label(element)) },
      { from: ["W006", "W007"], on: "#search-panel .store", to: (store) => openStore(store.dataset.store || "market") },
      { from: "W007", on: "#search-panel .row-action", run: (button) => { button.closest("li").remove(); return false; } },

      /* Home */
      { from: "W001", on: ".stores-buttons .solid", to: "V001" },
      { from: "W001", on: ".stores-buttons .outline", run: () => { allStores(); return false; } },
      { from: "W001", on: ".store-grid .store .browse", to: (control) => openStore(control.closest(".store").dataset.store) },
      { from: "W001", on: ".store-grid .invest", run: (control) => { invest(control.closest(".store").querySelector("h3").textContent.trim()); return false; } },
      { from: "W001", on: ".banner-button", to: () => collect(...IPHONES) },
      { from: "W001", on: ".categories .view-all", to: "W003" },
      { from: "W001", on: ".category-grid li", to: (tile) => topic(tile.querySelector(".spoken").textContent.trim()) },
      { from: "W001", on: ".cta.white", to: () => deals() },
      { from: "W001", on: ".tile.watch .cta", to: () => topic("Watches") },
      { from: "W001", on: ".tile.charger .cta", to: () => topic("Chargers") },
      { from: "W001", on: ".perfume-banner .cta", to: () => topic("Perfumes") },
      { from: "W001", on: ".stores .round:not(.fav), .deals .round:not(.fav), .month .round:not(.fav), .more .round:not(.fav)", run: (arrow) => { turn(arrow); return false; } },
      { from: "W001", on: ".card .add", run: (control) => { addCard(control); return false; } },
      { from: "W001", on: ".card .fav", run: (control) => { favourite(control); return false; } },
      { from: CARDS, setup: [uncover], on: ".card a.demo-product", run: (element) => openProduct(element.closest(".card")), to: "W022" },

      /* Links of the header and footer that have no page in the demo */
      { from: HEADER, setup: [uncover], on: ".store-header .top-links [data-copy]", run: (link) => { info(demo.label(link)); return false; } },
      { from: ["W001", ...PRODUCT.filter((frame) => frame !== "W027")], setup: [uncover], on: ".footer-cols li", run: (link) => { info(demo.label(link)); return false; } },
      { from: ["W033", "W034"], on: '.foot-links [role="link"]', run: (link) => { info(demo.label(link)); return false; } },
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
      { from: except(PRODUCT, "W023", "W026", "W027", "W030"), on: "#expand", to: "W027" },
      { from: "W027", on: ".viewer-close", back: true, to: "W022" },
      { from: ["W022", "W024", "W025"], on: "#save", run: () => { keep(current().id); }, to: "W029" },
      { from: "W029", on: "#save", after: true, run: (control) => { keep(current().id, control.getAttribute("aria-pressed") === "true"); return false; } },
      { from: ["W022", "W024", "W025", "W029"], on: "#share", to: "W030" },
      { from: "W030", on: "#share-close", back: true, to: "W022" },
      { from: except(PRODUCT, "W027", "W030"), on: ".stepper .step:not([data-end])", run: (button) => { step(button); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".summary .choice", run: (button) => { choose(button); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".add-basket", run: buy, to: "W028" },
      { from: except(PRODUCT, "W027", "W030"), on: ".buy-now", run: buy, to: "W039" },
      { from: except(PRODUCT, "W027", "W030"), on: ".shop .browse", to: () => openStore(current().store) },
      { from: except(PRODUCT, "W027", "W030"), on: ".shop .invest", run: () => { invest(pick(STORES[current().store])); return false; } },
      { from: except(PRODUCT, "W027"), setup: [uncover], on: ".similar .arrows .round", run: (arrow) => { turn(arrow); return false; } },
      { from: "W029", on: ".toast-go", run: () => { wishlist(); return false; } },
      { from: "W030", on: ".share-nets button", run: (control) => { say(t(`مشاركة تجريبية: لم يُرسل شيء إلى ${demo.label(control)}.`, `Sample share: nothing was sent to ${demo.label(control)}.`)); return false; } },
      { from: ["W024", "W029"], on: ".sorting .pick", run: (control) => { sortReviews(control); return false; } },
      { from: ["W024", "W029"], on: ".show-all", run: (control) => { control.hidden = true; say(t("هذه كل المراجعات التجريبية.", "These are all the sample reviews.")); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".similar .add", run: (button) => { addCard(button); return false; } },
      { from: except(PRODUCT, "W027", "W030"), on: ".similar .fav", run: (button) => { favourite(button); return false; } },

      /* The pictures under the product photo, on every product page. The page's own script runs first where it has one. */
      { from: except(PRODUCT, "W027", "W030"), setup: [uncover], on: ".strip .thumb, .strip .strip-next, .strip .next", after: true, run: (control) => { choosePicture(control); } },

      /* Specifications and comparison */
      { from: ["W023", "W026"], on: ".media .tools .round", text: word("أضف إلى المفضلة", "Add to favourites"), run: (control) => { favourite(control, current().id); return false; } },
      { from: ["W023", "W026"], on: ".media .tools .round", text: word("مشاركة", "Share"), run: () => { share(t("مشاركة المنتج", "Share the product"), "https://souqak.example/sample-product"); return false; } },
      { from: ["W023", "W026"], on: ".media .tools .round", text: word("تكبير الصورة", "Enlarge image"), to: "W027" },
      { from: "W023", on: ".contents .show-all", run: (control) => { control.hidden = true; say(t("هذه كل البيانات التجريبية.", "This is all the sample data.")); return false; } },
      { from: ["W023", "W026"], on: "#product-panel .sections li", text: word("حول", "About"), to: "W022" },
      { from: "W026", on: "#product-panel .sections li", text: word("المواصفات", "Specifications"), to: "W023" },
      { from: "W023", on: "#product-panel .sections li", text: word("قارن", "Compare"), to: "W026" },
      { from: ["W023", "W026"], on: "#product-panel .sections li", text: word("المراجعات", "Reviews"), to: "W024" },
      { from: ["W023", "W026"], on: "#product-panel .sections li", text: word("تحذيرات", "Warnings"), to: "W025" },

      /* Basket feedback */
      { from: "W028", on: "#added .go", to: cartFrame },
      /* The page under the box is the design's English one, so every way out of the box leaves this page. */
      { from: "W028", on: "#stay, #dismiss", back: true, to: "W022" },

      /* Results */
      { from: ["W031", "W033", "W034"], on: ".card .add", run: (control) => { addCard(control); return false; } },
      { from: ["W031", "W033", "W034"], on: ".card .like", run: (control) => { favourite(control); return false; } },
      { from: "W032", on: ".home-button", to: "W001" },
      { from: "W032", on: "main .all", to: "W003" },

      /* The picture of a card opens it too; the heart and + above win because their rules come first. */
      { from: CARDS, setup: [uncover], on: ".card .card-art, .card .shot", run: (element) => openProduct(element.closest(".card")), to: "W022" },
      { from: "W035", on: ".products .product .ph", setup: [uncover], run: (box) => { demo.save({ product: box.closest(".product").dataset.product }); }, to: "W022" },

      /* Store */
      { from: "W033", on: ".cat button.explore", to: (control) => {
        const name = control.closest(".cat").querySelector("h3").textContent.trim();
        const [ar, en, word] = CATEGORIES.find((names) => names.includes(name));
        return word === "phone" ? collect(...IPHONES) : collect([ar, en], LIST.filter((id) => make(id).store === "apple" && has(id, word)), "apple");
      } },
      { from: "W033", on: ".store-actions button", text: word("الدردشة مع المشرف", "Chat with the manager"), run: () => { chat(); return false; } },
      { from: "W033", on: ".store-actions .square", run: () => { share(t("مشاركة المتجر", "Share the store"), "https://souqak.example/sample-store"); return false; } },
      { from: "W033", on: ".store-actions button", text: word("المتجر غير المتصل بالإنترنت", "Offline store"), to: "W035" },
      { from: "W034", on: '.collection nav a', to: "W033" },
      { from: "W034", on: ".collection nav span:first-child", to: "W001" },
      { from: "W035", on: "dialog .close", back: true, to: "W033" },
      { from: "W035", on: ".acts button", text: word("الدردشة مع المشرف", "Chat with the store", "Chat with the manager"), setup: [uncover], run: () => { chat(); return false; } },
      { from: "W035", on: ".acts .square", setup: [uncover], run: () => { share(t("مشاركة المتجر", "Share the store"), "https://souqak.example/sample-store"); return false; } },
      { from: "W035", on: ".acts .follow", setup: [uncover], run: (control) => { const on = control.getAttribute("aria-pressed") !== "true"; control.setAttribute("aria-pressed", String(on)); say(on ? t("متابعة تجريبية.", "Sample follow.") : t("أُلغيت المتابعة التجريبية.", "Sample follow removed.")); return false; } },
      { from: "W035", on: ".products .like", setup: [uncover], run: (control) => { favourite(control, control.closest(".product").dataset.product); return false; } },
      { from: "W035", on: ".arrivals .arrow", setup: [uncover], run: (arrow) => { turn(arrow); return false; } },
    ],
    open: {
      W005: [".search-field"],
      W006: [".search-field"],
      W007: [".search-field"],
      W035: ["#open-locations"],
    },
    /* The window of each frame, and the frame that shows when the page closes it by itself. */
    behind: {
      W002: ["#account-panel", "W001"],
      W003: ["#browse-panel", "W001"],
      W004: ["#confirm", "W001"],
      W005: ["#search-panel", "W001"],
      W006: ["#search-panel", "W001"],
      W007: ["#search-panel", "W001"],
      W008: ["#cart-panel", "W001"],
      W009: ["#notice-panel", "W001"],
      W010: ["#language-panel", "W001"],
      W027: [".viewer-close", "W022"],
      W028: ["#added", () => { const { from } = demo.read(); demo.go(from && from !== "W028" ? from : "W022"); }],
      W030: ["#share-close", "W022"],
    },
    enter: {
      /* The design has this button in English on the Arabic page too. */
      W008: () => {
        if (lang !== "ar") return;
        const button = $("#cart-panel .keep");
        button.textContent = "تابع الاستكشاف";
        button.removeAttribute("lang");
        button.removeAttribute("dir");
      },
      W003: () => hide("#browse-note"),
      W005: () => searchBox("W005"),
      W006: () => searchBox("W006"),
      W007: () => searchBox("W007"),
      /* Choosing a language returns to the page the person came from. */
      W010: () => {
        const from = demo.read().from;
        const back = from && from !== "W010" ? from : "W001";
        /* The button names the other language, as on every other page. */
        if (lang === "en") { setText("#language-name", "العربية"); hide("#language .flag"); }
        for (const lang of ["ar", "en"]) {
          const row = $(`#pick-list a[href="?lang=${lang}"]`);
          if (row) row.href = demo.address(back, lang);
        }
      },
      /* This screen says that the product was added, so it is, unless the heart was already pressed again. */
      W029: () => keep(current().id, $("#save").getAttribute("aria-pressed") !== "false"),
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
