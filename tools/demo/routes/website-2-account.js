/* Slice B: sign-in, recovery, registration (W011-W021) and basket, checkout, orders, account, help (W036-W051).
   Sample data only. What is typed in a password field is compared once and never kept. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const t = (ar, en) => demo.t(ar, en);
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `W0${from + i}`);

  /* Fills fields for walk.mjs, as a person would. */
  const fill = (values) => () => {
    for (const [id, value] of Object.entries(values)) {
      const field = document.getElementById(id);
      if (!field) continue;
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };

  /* One plain status line, made once and placed after `beside`. */
  const say = (beside, text, bad) => {
    let line = document.getElementById("demo-b-note");
    if (!line) {
      line = document.createElement("p");
      line.id = "demo-b-note";
      line.setAttribute("role", "status");
      line.style.margin = "8px 0 0";
      line.style.textAlign = "center";
      beside.after(line);
    }
    line.style.color = bad ? "#b3261e" : "inherit";
    line.textContent = text;
  };
  /* True when every listed field has a value; else the person is stopped at the first empty one. */
  const filled = (beside, ids) => {
    $$("[aria-invalid=true]").forEach((field) => field.removeAttribute("aria-invalid"));
    const empty = ids.map((id) => document.getElementById(id)).find((field) => field && !field.value.trim());
    if (!empty) return true;
    const label = $(`label[for="${empty.id}"]`) ?? empty.closest("label")?.querySelector("span");
    const name = (label?.textContent || empty.getAttribute("aria-label") || empty.placeholder || "").trim();
    say(beside, t(`هذا الحقل مطلوب: ${name}`, `This field is needed: ${name}`), true);
    empty.setAttribute("aria-invalid", "true");
    empty.focus();
    return false;
  };

  /* Pages that switch their own language keep the address in step, so the next screen keeps it too. */
  const followLanguage = () => {
    $("#language")?.addEventListener("click", () => {
      location.replace(demo.address(demo.frame, demo.lang === "ar" ? "en" : "ar"));
    });
  };

  /* ---------- Sample panels: one dialog for everything the designs draw no screen for ---------- */
  const STYLE = {
    dialog: { boxSizing: "border-box", width: "min(440px, calc(100vw - 24px))", maxHeight: "calc(100dvh - 24px)", overflow: "auto", margin: "auto", padding: "20px", border: "0", borderRadius: "16px", background: "#fff", color: "#161524", font: "inherit", fontSize: "15px", textAlign: "start" },
    primary: { minHeight: "44px", padding: "8px 16px", border: "1px solid #7444a4", borderRadius: "10px", background: "#7444a4", color: "#fff", font: "inherit", cursor: "pointer", width: "auto" },
    soft: { minHeight: "44px", padding: "8px 16px", border: "1px solid #c6c8d0", borderRadius: "10px", background: "#fff", color: "#161524", font: "inherit", cursor: "pointer", width: "auto" },
    field: { boxSizing: "border-box", display: "block", width: "100%", minHeight: "44px", marginBlockStart: "4px", padding: "8px 12px", border: "1px solid #8a8996", borderRadius: "10px", background: "#fff", color: "#161524", font: "inherit" },
  };
  const make = (tag, text, parent, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    parent?.append(element);
    return element;
  };
  let openPanel = null;
  addEventListener("popstate", () => {
    if (!openPanel || history.state?.demoPanel) return;
    const { dialog, opener, then } = openPanel;
    openPanel = null;
    dialog.close();
    dialog.remove();
    if (then.run) then.run();
    else if (opener?.isConnected) opener.focus();
  });
  /* A dialog that Escape, its Close button and the browser's Back all close. */
  const panel = (opener, title) => {
    const dialog = make("dialog", "", document.body, "demo-panel");
    Object.assign(dialog.style, STYLE.dialog);
    dialog.dir = document.documentElement.dir;
    dialog.lang = document.documentElement.lang;
    dialog.setAttribute("aria-label", title);
    const then = {};
    const close = (run) => {
      then.run = run;
      history.back();
    };
    make("h2", title, dialog).style.margin = "0 0 12px";
    const body = make("div", "", dialog);
    const actions = make("div", "", dialog);
    Object.assign(actions.style, { display: "flex", flexWrap: "wrap", gap: "8px", marginBlockStart: "16px" });
    const note = make("p", "", dialog);
    note.setAttribute("role", "status");
    note.style.margin = "8px 0 0";
    const api = {
      dialog,
      body,
      close,
      text: (words, parent = body) => {
        const line = make("p", words, parent);
        line.style.margin = "0 0 8px";
        return line;
      },
      button: (words, run, primary) => {
        const button = make("button", words, actions);
        button.type = "button";
        Object.assign(button.style, primary ? STYLE.primary : STYLE.soft);
        button.addEventListener("click", run);
        return button;
      },
      say: (words, bad) => {
        note.style.color = bad ? "#b3261e" : "inherit";
        note.textContent = words;
      },
      field: (label, { value = "", readOnly = false, area = false } = {}) => {
        const wrap = make("label", label, body);
        Object.assign(wrap.style, { display: "block", marginBlockEnd: "10px" });
        const input = make(area ? "textarea" : "input", "", wrap);
        Object.assign(input.style, STYLE.field);
        input.autocomplete = "off";
        input.value = value;
        input.readOnly = readOnly;
        if (readOnly) input.style.background = "#f1f3f7";
        return input;
      },
      /* Stops at the first empty field and says which one. */
      need: (...inputs) => {
        const empty = inputs.find((input) => !input.value.trim());
        inputs.forEach((input) => input.setAttribute("aria-invalid", String(input === empty)));
        if (!empty) return true;
        api.say(t(`هذا الحقل مطلوب: ${empty.parentElement.firstChild.textContent}`, `This field is needed: ${empty.parentElement.firstChild.textContent}`), true);
        empty.focus();
        return false;
      },
      radios: (legend, options, chosen) => {
        const set = make("fieldset", "", body);
        Object.assign(set.style, { border: "0", margin: "0 0 10px", padding: "0" });
        make("legend", legend, set);
        return options.map(([value, words]) => {
          const label = make("label", "", set);
          Object.assign(label.style, { display: "flex", alignItems: "center", gap: "10px", minHeight: "44px" });
          const radio = make("input", "", label);
          radio.type = "radio";
          radio.name = "demo-choice";
          radio.value = value;
          radio.checked = value === chosen;
          make("span", words, label);
          return radio;
        });
      },
    };
    api.closer = api.button(t("إغلاق", "Close"), () => close());
    actions.append(api.closer);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches("input")) {
        event.preventDefault();
        actions.firstElementChild.click();
      }
    });
    history.pushState({ demoPanel: true }, "");
    openPanel = { dialog, opener, then };
    /* The buttons added by the caller come before Close. */
    queueMicrotask(() => {
      actions.append(api.closer);
      dialog.showModal();
      (dialog.querySelector("input:not([readonly]), textarea") ?? actions.firstElementChild).focus();
    });
    return api;
  };
  /* A control that only opens a panel. */
  const opens = (from, on, open, more = {}) => ({ from, on, run: (element) => (open(element), false), see: "dialog.demo-panel[open]", ...more });

  /* Drawn marks that act as controls get a role, the keyboard and Space. */
  const control = (element, role = "button", name) => {
    element.setAttribute("role", role);
    element.tabIndex = 0;
    element.style.cursor = "pointer";
    if (name) element.setAttribute("aria-label", name);
    element.dataset.demoControl = "1";
  };
  addEventListener("keydown", (event) => {
    if (event.key !== " " || !(event.target instanceof HTMLElement) || !event.target.dataset.demoControl) return;
    event.preventDefault();
    event.target.click();
  });

  /* Sign-in with a provider: said plainly, and no real provider page is imitated. */
  const provider = (button) => {
    const name = button.textContent.trim();
    const words = t(`"${name}" خطوة تجريبية: لا يُستخدم أي حساب حقيقي ولا يُرسل أي شيء.`, `"${name}" is a sample step: no real account is used and nothing is sent.`);
    if (demo.frame !== "W016") return whoIsIt(button, words);
    const box = panel(button, t("حساب جديد", "New account"));
    box.text(words);
    box.button(t("متابعة", "Continue"), () => box.close(() => demo.go("V002")), true);
  };
  /* The real site knows whose account it is. The demo asks, unless the account was made in this tab. */
  const whoIsIt = (button, words) => {
    const box = panel(button, t("أي حساب تفتح؟", "Which account do you open?"));
    if (words) box.text(words);
    box.text(t("في الموقع الحقيقي يحدد حسابك الصفحة التي تفتح. اختر هنا:", "On the real site your account decides which page opens. Choose here:"));
    for (const [kind, name] of Object.entries(SouqakEntry.NAMES)) box.button(t(...name), () => box.close(() => demo.go(SouqakEntry.land(kind))), kind === "customer");
  };

  /* ---------- W011-W021 ---------- */
  const signIn = () => {
    if (!filled($("#submit"), ["email", "password"])) return false;
    if ($("#password").value === "wrong") {
      if (demo.frame !== "W012") return true;
      say($("#submit"), t("كلمة المرور غير صحيحة. حاول مرة أخرى.", "Wrong password. Try again."), true);
      return false;
    }
    const kind = SouqakEntry.known($("#email").value);
    if (kind) demo.go(SouqakEntry.land(kind));
    else whoIsIt($("#submit"));
    return false;
  };
  const need = (ids) => (button) => filled(button, ids);
  const account = ["name", "phone", "country", "year", "month", "day", "password"];
  const place = ["postcode", "city", "address"];
  const auth = [
    { from: "W011", on: "#submit", run: signIn, to: () => ($("#password").value === "wrong" ? "W012" : undefined), see: "dialog.demo-panel[open]", setup: [fill({ email: "shopper@example.com", password: "sample-only" })] },
    { from: "W011", on: "#submit", to: "W012", native: true, setup: [fill({ email: "shopper@example.com", password: "wrong" })] },
    { from: "W012", on: "#submit", run: signIn, see: "dialog.demo-panel[open]" },
    { from: ["W011", "W012"], on: 'a[href*="frame=w013"]', to: "W013", native: true },
    { from: ["W011", "W012"], on: 'a[href*="frame=w016"]', to: "W016", native: true },
    { from: "W013", on: "a[href*='frame=w011']", to: "W011", native: true },
    { from: "W013", on: "form button.primary", to: "W014", native: true, setup: [() => $$(".code input").forEach((digit, i) => (digit.value = digit.value || String(i)))] },
    { from: "W014", on: "form button.primary", to: "W015", native: true, setup: [fill({ password: "Sample-word1", again: "Sample-word1" })] },
    { from: "W015", on: "a[href*='frame=w011']", to: "W011", native: true },
    { from: "W016", on: "form button.primary", run: (button) => { if (!filled(button, ["email"])) return false; SouqakEntry.joining($("#email").value); }, to: "V002", setup: [fill({ email: "shopper@example.com" })] },
    { from: "W016", on: "a[href*='frame=w011']", to: "W011", native: true },
    /* W017 is the older list of three kinds; V002 stands in its place. From the list of screens it still leads on. */
    { from: "W017", on: "a.button", text: [/seller/i, /كبائع/], to: "V003" },
    { from: "W017", on: "a.button", text: [/investor/i, /كمستثمر/], run: () => { SouqakEntry.join("investor"); }, to: "I001" },
    { from: "W017", on: "a.button", text: [/shopper/i, /كعميل/], to: "W018", native: true },
    { from: "W018", on: "form button.primary", run: need(account), to: "W019", setup: [fill({ name: "Sample Shopper", phone: "000", country: "sa", year: "2000", month: "01", day: "01", password: "sample-only" })] },
    { from: "W019", on: "form button.primary", run: need(place), to: "W020", setup: [fill({ postcode: "00000", city: "1", address: "Sample street" })] },
    { from: "W020", on: "form button.primary", to: "W021", native: true },
    { from: "W020", on: "a[href*='frame=w021']", to: "W021", native: true },
    { from: "W021", on: ".finish button", run: () => { SouqakEntry.join("customer"); }, to: "W001" },
    opens(["W011", "W012", "W016"], ".social button", provider),
  ];

  /* ---------- Basket, money and orders, shared by every frame below ---------- */
  const SHIPPING = { sameday: 1299, express: 599, standard: 0, pickup: 0 };
  const usd = new Intl.NumberFormat(demo.lang, { style: "currency", currency: "USD", currencyDisplay: "code" });
  /* In Arabic a minus turns the whole amount round, so the number and its minus are kept together. */
  const money = (cents) => {
    const text = usd.format(Math.abs(cents || 0) / 100);
    if (!(cents < 0)) return text;
    return demo.lang === "ar" ? text.replace(/[\d.,]+/, (number) => `\u2066-${number}\u2069`) : `-${text}`;
  };
  const word = (value) => (typeof value === "string" ? value : Array.isArray(value) ? value[demo.lang === "ar" ? 0 : 1] ?? "" : value?.[demo.lang] ?? value?.en ?? value?.ar ?? "");
  const nameOf = (item) => word(item.name) || word({ ar: item.nameAr, en: item.nameEn });
  const cents = (price) => Math.round((typeof price === "number" ? price : Number(String(price?.amount ?? price ?? "").replace(/[^\d.]/g, ""))) * 100) || 0;
  /* The shop saves only what was added and how many; the sample name and price are filled in here. */
  const bag = () => (demo.read().basket || []).map((item) => (nameOf(item) && cents(item.price) > 0 ? item : {
    ...item,
    name: item.id === "macbook"
      ? ["ماك بوك إير 13 بوصة من آبل بشريحة M4، 256 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 256 GB"]
      : ["منتج تجريبي", "Sample product"],
    price: 849.99,
  }));
  const priced = () => bag().length > 0;
  const chosen = () => bag().filter((item) => !item.off);
  /* The lines W036 draws, in its order. A screen opened on its own shows these, so that every page agrees. */
  const MAC = ["ماك بوك إير 13 بوصة من آبل بشريحة M4، 256 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 256 GB"];
  const DRAWN = [
    MAC,
    ["ساعة آبل سيريس 10 بحجم 46 مم", "Apple Watch Series 10 GPS 46 mm"],
    MAC,
    ["وحدة تحكم لاسلكية من مايكروسوفت إكس بوكس", "Microsoft Xbox Elite Wireless Controller"],
    MAC,
  ].map((name, i) => ({ id: `s${i + 1}`, name, price: 849.99, was: 896.25, qty: 1, off: i > 2 }));
  /* What is being bought: the demo basket, or the drawn one while nobody has changed it. */
  const buying = () => (demo.read().basket ? chosen() : DRAWN.filter((item) => !item.off));
  const totals = (items, promo = !!demo.read().promo) => {
    const state = demo.read();
    const subtotal = items.reduce((sum, item) => sum + cents(item.was || item.price) * (item.qty || 1), 0);
    const paid = items.reduce((sum, item) => sum + cents(item.price) * (item.qty || 1), 0);
    const discount = subtotal - paid + (promo ? Math.round(paid / 10) : 0);
    const fee = items.length ? SHIPPING[state.shipping] || 0 : 0;
    return { count: items.reduce((sum, item) => sum + (item.qty || 1), 0), subtotal, discount, fee, total: subtotal - discount + fee };
  };
  const change = (id, values) => demo.save({ basket: bag().map((item) => (item.id === id ? { ...item, ...values } : item)) });
  const drop = (id) => demo.save({ basket: bag().filter((item) => item.id !== id) });
  const step = (id, up) => {
    const item = bag().find((line) => line.id === id);
    if (item) change(id, { qty: Math.max(1, Math.min(99, (item.qty || 1) + (up ? 1 : -1))) });
  };
  const badge = () => {
    const count = bag().reduce((sum, item) => sum + (item.qty || 1), 0);
    const cart = $('.store-header [data-label="cart"]');
    if (!cart?.querySelector(".badge")) return;
    cart.querySelector(".badge").textContent = String(count);
    cart.setAttribute("aria-label", t("السلة، ", "Basket, ") + count);
  };
  const itemsWord = (count) => t(count === 0 ? "0 عنصر" : count === 1 ? "عنصر واحد" : count === 2 ? "عنصران" : `${count} ${count > 2 && count < 11 ? "عناصر" : "عنصرًا"}`, count === 1 ? "1 item" : `${count} items`);
  const freeOr = (fee) => (fee ? money(fee) : t("مجاني", "Free"));
  const set = (element, text) => { if (element) element.textContent = text; };
  /* Some of these pages style their notes so that `hidden` alone does not hide them. */
  function gone(selector) {
    $$(selector).forEach((note) => (note.style.display = "none"));
  }

  /* What a drawn page needs on top of its own style to look as designed. */
  const dress = (css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  };
  /* The pages write a card number for right to left. In English the hidden digits come first. */
  const cardNumber = (number) => {
    if (demo.lang === "en" && number) number.append(number.firstElementChild);
  };

  /* ---------- Product pictures, shared by the basket and the orders ---------- */
  /* The picture map goes by place on the page, which a changed basket or a new order does not fit. So the pictures
     asked for here come first in the map of this frame. */
  const picture = (box, [art, fit, ar, en], more) => {
    const map = window.SOUQAK_ART?.frames;
    if (!box || !map) return;
    const on = `[data-picture="${art}"]`;
    box.dataset.picture = art;
    /* The box may hold the picture of its place already. */
    box.removeAttribute("data-art-wanted");
    map[demo.frame] = [{ on, art, fit, alt: { ar, en }, ...more }, ...(map[demo.frame] || []).filter((entry) => entry.on !== on)];
  };
  const TILE = { color: "#f1f3f7" };
  const WHITE = { color: "#fff" };
  const LAPTOP = ["p004@W036", "70% auto", "حاسوب محمول", "Laptop"];
  const WATCH = ["p035@W036", "auto 53%", "ساعة ذكية", "Smart watch"];
  const HEADPHONES = ["p002@W036", "auto 52%", "سماعات رأس", "Headphones"];
  const CONTROLLER = ["p063@W036", "63% auto", "ذراع تحكم", "Game controller"];
  const MOUSE = ["p061@W036", "auto 63%", "فأرة", "Mouse"];
  /* By the English name, so that a name and its picture belong together. The last one stands for anything else. */
  const KINDS = [
    [/macbook|laptop/i, LAPTOP],
    [/watch/i, WATCH],
    [/headphones/i, HEADPHONES],
    [/headset/i, ["p112@W046", "auto 60%", "سماعة رأس بميكروفون", "Headset with microphone"]],
    [/earphones|airpods/i, ["p008", "auto 53%", "سماعات أذن", "Earphones"]],
    [/controller/i, CONTROLLER],
    [/mouse/i, MOUSE],
    [/charger/i, ["p098", "cover", "شاحن", "Charger"]],
    [/iphone 16/i, ["p056", "auto 62%", "هاتف", "Phone"]],
    [/phone/i,["p120", "auto 62%", "هاتف", "Phone"]],
    [/ipad|tablet/i, ["p072", "auto 62%", "جهاز لوحي", "Tablet"]],
    [/\btv\b/i, ["p085", "66% auto", "شاشة", "Screen"]],
    [/bag/i, ["p044@W011", "auto 58%", "حقيبة يد", "Handbag"]],
    [/shoes/i, ["p037@W011", "66% auto", "حذاء رياضي", "Sports shoes"]],
    [/shirt/i, ["p007", "auto 58%", "قميص", "Shirt"]],
    [/furniture|chair/i, ["p009", "auto 60%", "كرسي", "Chair"]],
    [/cat food/i, ["p054", "auto 60%", "طعام قطط", "Cat food"]],
    [/^/, ["w028-bag", "auto 60%", "منتج", "Product"]],
  ];
  const pictureOf = (item) => {
    const name = Array.isArray(item.name) ? item.name[1] : item.name?.en ?? item.name ?? "";
    return KINDS.find(([kind]) => kind.test(name))[1];
  };
  /* The drawn basket: the design gives its third and fifth line another picture than their name. */
  const DRAWN_PICTURES = { s1: LAPTOP, s2: WATCH, s3: HEADPHONES, s4: CONTROLLER, s5: MOUSE };
  const DRAWN_MARKS = [
    ["w036-apple", "contain", "شعار أبل", "Apple logo"],
    ["w036-microsoft", "contain", "شعار مايكروسوفت", "Microsoft logo"],
    ["p068", "contain", "شعار لوجيتك", "Logitech logo"],
  ];
  /* The bag at the right end of the logo. */
  const SOUQAK = ["logo", "auto 100%", "شعار سوقك", "Souqak logo"];
  const RIGHT = { at: "right center" };
  /* The stores by the names the shop gives them. A store without a mark of its own gets the plain shop. */
  const PLAIN = ["w006-store", "contain", "شعار المتجر", "Store logo"];
  const SELLERS = {
    apple: [["المتجر الرسمي لأبل", "Official Apple store"], DRAWN_MARKS[0]],
    microsoft: [["مايكروسوفت الرسمية", "Microsoft official"], DRAWN_MARKS[1]],
    logitech: [["متجر لوجيتك الرسمي", "Logitech official store"], DRAWN_MARKS[2]],
    market: [["متجر سوقك", "Souqak Market"], SOUQAK, RIGHT],
    furniture: [["متجر أثاث السلطان", "Al Sultan Furniture"], PLAIN],
    bags: [["متجر حقائب زارا", "Zara Bags store"], PLAIN],
  };
  const SOLD_BY = { s1: "apple", s2: "apple", s3: "apple", s4: "microsoft", s5: "logitech", macbook: "apple", watchse: "apple", aldo: "bags", dress: "bags", handbag: "bags", gown: "bags" };
  /* The shop's sample items end with their store: g|Arabic|English|number|store. */
  const sellerOf = (item) => SELLERS[SOLD_BY[item.id] ?? String(item.id).split("|")[4]] ?? SELLERS.market;
  const sellersOf = (items) => [...new Set(items.map(sellerOf))];
  const sellerNames = (items) => sellersOf(items).map(([name]) => word(name)).join(t("، ", ", "));

  /* ---------- Addresses, shared by W037, W039, W040 and W050 ---------- */
  const sample =(id, ar, en, streetAr, streetEn, phone) => ({ id, name: { ar, en }, line: { ar: streetAr, en: streetEn }, phone });
  const SAMPLES = [
    sample("home", "عنوان المنزل", "Home address", "10 شارع المثال، حي النموذج، مدينة العرض", "10 Example Street, Sample District, Demo City", "202-555-0110"),
    sample("office", "عنوان المكتب", "Office address", "20 شارع التجربة، حي النموذج، مدينة العرض", "20 Sample Street, Sample District, Demo City", "202-555-0111"),
    sample("pickup", "عنوان الاستلام", "Pickup address", "30 شارع العرض، حي النموذج، مدينة العرض", "30 Demo Street, Sample District, Demo City", "202-555-0112"),
  ];
  const addresses = () => demo.read().addresses || SAMPLES;
  const defaultId = () => (addresses().some((a) => a.id === demo.read().defaultAddress) ? demo.read().defaultAddress : addresses()[0]?.id);
  const shipTo = () => addresses().find((a) => a.id === demo.read().shipTo) || addresses().find((a) => a.id === defaultId());

  /* ---------- Basket W036-W038 ---------- */
  const shut = () => $("#remove")?.close();
  const lineQty = (line) => Number(line.querySelector(".qty").lastChild.textContent) || 1;
  /* The amounts in the order summary, the same block on the basket, shipping and payment pages. */
  const paintSummary = ({ count, subtotal, discount, fee, total }) => {
    const rows = $$(".summary dl > .row");
    set(rows[0].querySelector("dt span"), t(`المجموع الفرعي (${itemsWord(count)})`, `Subtotal (${itemsWord(count)})`));
    set(rows[0].querySelector("bdi"), money(subtotal));
    set(rows[1].querySelector("bdi"), money(discount ? -discount : 0));
    set(rows[2].querySelector("bdi"), freeOr(fee));
    set(rows[rows.length - 1].querySelector("bdi"), money(total));
  };
  const drawnRows = () => $$(".store li.product");
  /* The first change on the drawn basket makes it the demo's basket, with the same lines and amounts. */
  const materialise = () => {
    if (demo.read().basket) return;
    const basket = [];
    drawnRows().forEach((line, i) => {
      line.dataset.id = DRAWN[i].id;
      if (line.hidden) return;
      const ticked = line.querySelector("input").checked && line.closest(".store").querySelector(".store-head input").checked;
      basket.push({ ...DRAWN[i], qty: lineQty(line), off: !ticked });
    });
    demo.save({ basket });
  };
  const drawnBought = () =>
    drawnRows().flatMap((line, i) =>
      !line.hidden && line.querySelector("input").checked && line.closest(".store").querySelector(".store-head input").checked
        ? [{ ...DRAWN[i], qty: lineQty(line) }] : []);
  const basketSummary = () => {
    const sum = totals(demo.read().basket ? chosen() : drawnBought());
    paintSummary(sum);
    set($(".cart-head h1"), t(`عرباتك (${itemsWord(sum.count)})`, `Your basket (${itemsWord(sum.count)})`));
    gone("#stale");
  };
  const paintPrices = () => {
    for (const price of $$(".store .prices strong, .store .prices s")) {
      price.dir = "auto";
      price.textContent = money(price.matches("s") ? 89625 : 84999);
    }
    set($("#remove [data-copy=t7]"), money(84999));
  };
  /* A basket that began as the drawn one keeps the drawn stores and pictures. */
  const drawnAgain = () => {
    const items = bag();
    drawnRows().forEach((line, i) => {
      const item = items.find((entry) => entry.id === DRAWN[i].id);
      if (!item) return line.remove();
      line.dataset.id = item.id;
      line.querySelector(".qty").lastChild.textContent = ` ${item.qty || 1}`;
      line.querySelector("input").checked = !item.off;
    });
    for (const store of $$(".stores .store")) {
      const boxes = $$("li.product input", store);
      if (!boxes.length) store.remove();
      else store.querySelector(".store-head input").checked = boxes.some((input) => input.checked);
    }
  };
  /* The line W038 asks about: the one whose last piece was taken off, else the first. */
  const asked = () => {
    const items = priced() ? bag() : DRAWN;
    return items.find((item) => item.id === demo.read().removing) ?? items[0];
  };
  const paintAsked = () => {
    if (!$("#remove")) return;
    const item = asked();
    picture($(".chosen-art"), DRAWN_PICTURES[item.id] ?? pictureOf(item), TILE);
    if (!priced()) return;
    $$("#remove [data-copy=t5], #remove [data-copy=t6]").forEach((element) => set(element, nameOf(item)));
    set($("#remove [data-copy=t7]"), money(cents(item.price)));
  };
  /* Back, after the last product was removed: the basket is empty, not the drawn one. The question of W038 that was answered
     does not come again either. */
  const outdated = () => {
    if (demo.read().basket && !priced()) return "W037";
    const back = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
    return demo.frame === "W038" && back && priced() && demo.read().removing === null ? "W036" : "";
  };
  addEventListener("pageshow", (event) => { if (event.persisted && ["W036", "W038"].includes(demo.frame)) location.reload(); });
  const basketPage = () => {
    const now = outdated();
    if (now) return location.replace(demo.address(now));
    /* The design's page is as tall as its three stores. A shorter basket ends after its content. */
    dress(".columns { min-block-size: 0; }");
    drawnRows().forEach((line, i) => picture(line.querySelector(".shot"), DRAWN_PICTURES[DRAWN[i].id], TILE));
    $$(".store-head .store-logo").forEach((mark, i) => picture(mark, DRAWN_MARKS[i]));
    /* Minus, number, plus from left to right in both languages. */
    dress('[dir="ltr"] .stepper { flex-direction: row-reverse; }');
    set($(".ship-text p"), word(shipTo()?.name));
    set($("#preview-note"), t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));
    paintPrices();
    if (priced() && bag().every((item) => DRAWN_PICTURES[item.id])) {
      drawnAgain();
      badge();
    } else if (priced()) {
      const items = bag();
      const asking = $("#line");
      const removing = asking && items.find((item) => item.id === asked().id);
      const template = $$(".store li.product")[1].cloneNode(true);
      template.querySelector("h3").removeAttribute("id");
      template.querySelector("input").removeAttribute("aria-labelledby");
      $$(".action-note", template).forEach((note) => note.remove());
      const lines = removing ? [removing, ...items.filter((item) => item !== removing)] : items;
      const rows = new Map(lines.map((item, index) => {
        const line = index === 0 && asking ? asking : template.cloneNode(true);
        line.dataset.id = item.id;
        picture(line.querySelector(".shot"), DRAWN_PICTURES[item.id] ?? pictureOf(item), TILE);
        set(line.querySelector("h3"), nameOf(item));
        const price = line.querySelector(".prices strong");
        price.textContent = money(cents(item.price));
        line.querySelector(".prices s")?.remove();
        line.querySelector(".options")?.remove();
        line.querySelector(".qty").lastChild.textContent = ` ${item.qty || 1}`;
        line.querySelector("input").checked = !item.off;
        return [item, line];
      }));
      /* One box for each store, in the order of the lines. */
      const box = $(".stores .store");
      const boxes = sellersOf(lines).map((seller) => {
        const store = box.cloneNode(true);
        const [name, ...mark] = seller;
        const sold = lines.filter((item) => sellerOf(item) === seller);
        [store, ...$$("[aria-labelledby]", store)].forEach((element) => element.removeAttribute("aria-labelledby"));
        store.querySelector("h2").removeAttribute("id");
        set(store.querySelector("h2"), word(name));
        picture(store.querySelector(".store-logo"), ...mark);
        store.querySelector("ul").replaceChildren(...sold.map((item) => rows.get(item)));
        const head = store.querySelector(".store-head input");
        head.setAttribute("aria-label", word(name));
        head.checked = sold.some((item) => !item.off);
        return store;
      });
      box.before(...boxes);
      $$(".stores .store").filter((store) => !boxes.includes(store)).forEach((store) => store.remove());
      badge();
    }
    paintAsked();
    basketSummary();
    for (const input of $$(".store input[type=checkbox], .gift input")) {
      input.disabled = false;
      input.removeAttribute("aria-describedby");
    }
    gone("[id^=why-]");
    $(".stores").addEventListener("change", (event) => {
      const store = event.target.closest(".store");
      const boxes = $$("li input[type=checkbox]", store);
      const head = store.querySelector(".store-head input");
      if (event.target === head) boxes.forEach((input) => (input.checked = head.checked));
      else head.checked = boxes.some((input) => input.checked);
      materialise();
      for (const line of $$("li.product[data-id]", store)) change(line.dataset.id, { off: !line.querySelector("input").checked });
      basketSummary();
      badge();
    });
  };
  const dropLine = (line) => {
    materialise();
    drop(line.dataset.id);
    const store = line.closest(".store");
    line.remove();
    if (!store.querySelector("li.product")) store.remove();
    badge();
    if (!$(".store li.product")) return demo.go("W037");
    basketSummary();
  };
  const askRemove = (button, line) => {
    const box = panel(button, t("إزالة العنصر من السلة؟", "Remove the item from the basket?"));
    box.text(line.querySelector("h3").textContent.trim());
    box.button(t("إزالة", "Remove"), () => box.close(() => dropLine(line)), true);
  };
  /* W036 sends the last one to W038, the drawn question. W038 asks with that question, or a box for another line. */
  const quantity = (button) => {
    const line = button.closest("li");
    const count = line.querySelector(".qty").lastChild;
    const now = lineQty(line);
    const up = button.dataset.label === "more";
    if (!up && now === 1) {
      if (demo.frame === "W036") {
        materialise();
        demo.save({ removing: line.dataset.id });
        return true;
      }
      if (button.id !== "ask") askRemove(button, line);
      else {
        if (priced()) demo.save({ removing: line.dataset.id });
        paintAsked();
        $("#remove").showModal();
      }
      return false;
    }
    materialise();
    count.textContent = ` ${Math.min(99, now + (up ? 1 : -1))}`;
    step(line.dataset.id, up);
    basketSummary();
    badge();
    return false;
  };
  const removeAsked = () => {
    if (!priced()) {
      basketSummary();
      return true;
    }
    drop(asked().id);
    demo.save({ removing: null });
    $("#remove").close();
    demo.go(bag().length ? "W036" : "W037");
    return false;
  };
  const picker = (button) => {
    const colour = button.classList.contains("color");
    const label = colour ? button.querySelector("span:not(.dot)") : button.querySelector("bdi");
    const options = colour ? [t("أزرق سماوي", "Sky blue"), t("فضي", "Silver"), t("أسود داكن", "Midnight")] : ["256 GB", "512 GB", "1 TB"];
    const box = panel(button, colour ? t("اختر اللون", "Choose a colour") : t("اختر السعة", "Choose a size"));
    const radios = box.radios(t("خيارات تجريبية", "Sample options"), options.map((value) => [value, value]), label.textContent.trim());
    box.button(t("تطبيق", "Apply"), () => {
      const picked = radios.find((radio) => radio.checked);
      if (picked) label.textContent = picked.value;
      box.close();
    }, true);
  };
  const emptyNote = (button) => {
    const box = panel(button, t("لا يمكن المتابعة", "Nothing to check out"));
    box.text(t("لا توجد منتجات محددة في السلة.", "There are no selected products in the basket."));
    box.button(t("استكشف المنتجات", "Explore products"), () => box.close(() => demo.go("W001")), true);
  };
  const toCheckout = (button) => {
    materialise();
    if (!chosen().length) {
      emptyNote(button);
      return false;
    }
    return true;
  };
  const emptyBasket = () => demo.save({ basket: [] });

  /* W037: the empty basket. */
  const chooseShipTo = (button) => {
    const box = panel(button, t("الشحن إلى", "Ship to"));
    const radios = box.radios(t("عناوين تجريبية", "Sample addresses"), addresses().map((a) => [a.id, `${word(a.name)}${t("، ", ", ")}${word(a.line)}`]), shipTo()?.id);
    box.button(t("تطبيق", "Apply"), () => {
      const picked = radios.find((radio) => radio.checked);
      if (picked) demo.save({ shipTo: picked.value });
      set($(".ship-text p"), word(shipTo()?.name));
      box.close();
    }, true);
  };

  const carts = ["W036", "W038"];
  const basket = [
    { from: carts, on: "button.clear", run: emptyBasket, to: "W037", setup: [shut] },
    { from: carts, on: ".summary button.confirm", run: toCheckout, to: "W039", setup: [shut] },
    { from: carts, on: ".ship-to button.change", run: () => materialise(), to: "W039", setup: [shut] },
    { from: carts, on: ".store li.product label.round", native: true, see: ".summary", setup: [shut] },
    { from: "W036", on: 'button.step[data-label="more"]', run: quantity, see: ".qty" },
    { from: "W036", on: 'button.step[data-label="less"]', run: quantity, to: "W038" },
    { from: "W037", on: "button.explore", to: "W001" },
    opens("W037", ".ship-to button.change", chooseShipTo),
    opens("W037", ".summary button.confirm", emptyNote),
    { from: "W037", on: ".gift label.round", native: true, see: ".gift input:checked" },
    { from: "W038", on: "#confirm", run: removeAsked, after: false, to: null, setup: [() => $("#remove").open || $("#ask").click()], when: () => priced() },
    { from: "W038", on: "#confirm", run: removeAsked, after: true },
    { from: "W038", on: "button.undo", run: () => basketSummary(), after: true, see: "#line", setup: [() => $("#confirm").click()], when: () => !priced() },
    { from: "W038", on: "#keep, #close", back: true, to: "W036" },
    { from: "W038", on: "#ask", run: quantity, see: "#remove[open]", setup: [shut] },
    { from: "W038", on: "button.step:not(#ask)", run: quantity, see: ".qty", setup: [shut] },
    opens(carts, "button.option", picker, { setup: [shut] }),
  ];

  /* ---------- Checkout W039-W044 ---------- */
  /* The address dialog belongs to the same page: tell the demo which of the two frames is showing. */
  const dialogFrame = () => (demo.frame = $("#dialog").open ? "W040" : "W039");
  const CARDS = "section.demo-none, .content > .place";
  let rowTemplate;
  const addressRows = () => {
    const list = $(".content");
    rowTemplate ??= $(CARDS).cloneNode(true);
    $$(CARDS).forEach((old) => old.remove());
    for (const address of addresses()) {
      const row = rowTemplate.cloneNode(true);
      row.dataset.id = address.id;
      const on = address.id === shipTo()?.id;
      row.classList.toggle("current", on);
      row.toggleAttribute("aria-current", on);
      if (on) row.setAttribute("aria-current", "true");
      set(row.querySelector("h3"), word(address.name));
      const tag = row.querySelector(".tag");
      if (address.id === defaultId()) set(tag, t("افتراضي", "Default"));
      else tag.remove();
      set(row.querySelector(".street"), word(address.line));
      if (address.phone) set(row.querySelector(".tel bdi"), address.phone);
      else row.querySelector(".tel").remove();
      control(row.querySelector(".place-text"), "button", t(`الشحن إلى: ${word(address.name)}`, `Ship to: ${word(address.name)}`));
      const edit = row.querySelector("button.edit");
      edit.disabled = false;
      edit.removeAttribute("aria-describedby");
      edit.setAttribute("aria-label", t(`تعديل: ${word(address.name)}`, `Edit: ${word(address.name)}`));
      $$(".action-note", row).forEach((note) => note.remove());
      list.append(row);
    }
  };
  const pickAddress = (text) => {
    const row = text.closest(".place");
    demo.save({ shipTo: row.dataset.id });
    $$(CARDS).forEach((other) => {
      other.classList.toggle("current", other === row);
      if (other === row) other.setAttribute("aria-current", "true");
      else other.removeAttribute("aria-current");
    });
    return false;
  };
  const paintShipping = () => {
    for (const radio of $$("input[name=ship]")) {
      const fee = SHIPPING[radio.value];
      set(radio.closest("label").querySelector(".price"), fee ? `+${money(fee)}` : t("مجاني", "Free"));
    }
    paintSummary(totals(buying()));
  };
  const dialogValues = () => $$("#dialog textarea, #dialog input:not([type=checkbox])");
  const resetDialog = () => {
    demo.save({ editing: null });
    dialogValues().forEach((field) => (field.value = field.dataset.start));
    $("#dialog [role=switch]").checked = false;
    set($("#dialog-title"), t("إضافة عنوان شحن جديد", "Add a new shipping address"));
    $("#demo-b-note")?.remove();
  };
  const prefill = () => {
    const address = addresses().find((a) => a.id === demo.read().editing);
    if (!address) return;
    const [first, ...rest] = word(address.name).split(" ");
    $("#first").value = first;
    $("#last").value = rest.join(" ");
    $("#full").value = word(address.line);
    if (address.phone) $("#phone").value = address.phone;
    $("#dialog [role=switch]").checked = address.id === defaultId();
    set($("#dialog-title"), t("تعديل عنوان الشحن", "Edit the shipping address"));
  };
  const editHere = (button) => {
    demo.save({ editing: button.closest(".place").dataset.id });
    $("#add").click();
    prefill();
    return false;
  };
  /* True when the address box was opened from the account's address page, which it returns to. */
  let forAccount = false;
  const saveAddress = (button) => {
    if (!filled(button, ["first", "last", "full"])) return false;
    const editing = demo.read().editing;
    const id = editing || `a${Date.now().toString(36)}`;
    const values = { id, name: `${$("#first").value} ${$("#last").value}`.trim(), line: $("#full").value.trim() };
    if ($("#phone").value.trim()) values.phone = $("#phone").value.trim();
    const list = addresses().map((a) => (a.id === id ? { ...a, ...values } : a));
    if (!editing) list.push(values);
    demo.save({ addresses: list, shipTo: id, ...($("#dialog [role=switch]").checked ? { defaultAddress: id } : {}) });
    if (forAccount) {
      demo.save({ editing: null });
      demo.go("W050");
    } else {
      addressRows();
      $("#close").click();
    }
    return false;
  };
  const STORES = () => [t("فرع سوقك التجريبي، حي المثال", "Souqak sample branch, Example District"), t("نقطة استلام تجريبية، حي العينة", "Sample pickup point, Sample District")];
  const SEGMENT = { pickup: '.segments button:has([data-copy="pickup"])', ship: '.segments button:has([data-copy="stepShip"])' };
  const pickupView = (on) => {
    let stores = $("#demo-stores");
    if (!stores) {
      stores = make("fieldset", "", $(".content"));
      stores.id = "demo-stores";
      Object.assign(stores.style, { border: "0", padding: "0", margin: "16px 0 0" });
      make("legend", t("اختر متجر الاستلام (تجريبي)", "Choose a pickup store (sample)"), stores);
      STORES().forEach((name, index) => {
        const label = make("label", "", stores);
        Object.assign(label.style, { display: "flex", alignItems: "center", gap: "12px", minHeight: "56px", padding: "8px 16px", marginBlockStart: "8px", border: "1px solid #c6c8d0", borderRadius: "12px", cursor: "pointer" });
        const radio = make("input", "", label);
        radio.type = "radio";
        radio.name = "store";
        radio.value = name;
        radio.checked = demo.read().pickup ? demo.read().pickup === name : index === 0;
        radio.addEventListener("change", () => demo.save({ pickup: name }));
        make("strong", name, label);
      });
    }
    stores.style.display = on ? "" : "none";
    for (const element of $$(`.content > .ships, .content > .billing-head, ${CARDS}`)) element.style.display = on ? "none" : "";
    for (const [name, selector] of Object.entries(SEGMENT)) {
      const active = (name === "pickup") === on;
      $(selector).classList.toggle("current", active);
      $(selector).setAttribute("aria-pressed", String(active));
    }
  };
  const pickup = (on) => () => {
    const radio = $("input[name=ship]:checked");
    demo.save({ shipping: on ? "pickup" : radio.value, pickup: demo.read().pickup || STORES()[0] });
    pickupView(on);
    if (!on) radio.dispatchEvent(new Event("change", { bubbles: true }));
    paintShipping();
    return false;
  };
  let shippingReady = false;
  function shippingPage() {
    if (shippingReady) return;
    shippingReady = true;
    forAccount = demo.frame === "W040" && demo.read().from === "W050";
    for (const name of ["first", "last", "full"]) $(`#dialog label:has([data-copy="${name}"]) textarea`).id = name;
    dialogValues().forEach((field) => (field.dataset.start = field.value));
    $$(".segments button, #dialog button.save-address").forEach((button) => {
      button.disabled = false;
      button.removeAttribute("aria-describedby");
    });
    gone("[id^=why-]");
    set($("#preview-note"), t("استخدم بيانات تجريبية. يبقى العنوان في هذا العرض حتى تغلق علامة التبويب.", "Use sample details. The address stays in this demo until you close the tab."));
    addressRows();
    const state = demo.read();
    for (const radio of $$("input[name=ship]")) {
      radio.addEventListener("change", () => {
        demo.save({ shipping: radio.value });
        paintShipping();
      });
    }
    const saved = $(`input[name=ship][value="${state.shipping}"]`);
    if (saved) {
      saved.checked = true;
      saved.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (state.shipping === "pickup") pickupView(true);
    paintShipping();
    badge();
    if (demo.frame === "W040") prefill();
    $("#dialog").addEventListener("close", () => {
      if ($("#dialog").open) return;
      if (forAccount) {
        demo.save({ editing: null });
        return demo.go("W050");
      }
      resetDialog();
      dialogFrame();
    });
  }

  /* W041, W042: payment. The code is saved only by Apply; W042 opened on its own only shows it. */
  const CODE = "HAPPYSHOP22";
  let promoShown = false;
  const paintPayment = () => paintSummary(totals(buying(), promoShown));
  /* The design writes this button in English on the Arabic page too. */
  const arabicApplied = () => {
    for (const button of $$(".promo .applied")) {
      button.lang = demo.lang;
      button.textContent = t("تم تطبيق الرمز", "Code applied");
    }
  };
  const showPromo = (on) => {
    promoShown = on;
    $("#code").value = on ? CODE : "";
    $("#apply").hidden = on;
    $("#applied").hidden = !on;
    $("#success").hidden = !on;
    $(".progress li:last-child .bar").className = `bar ${on ? "full" : "part"}`;
    set($("#success [data-copy=success]"), t("مبروك! حصلت على خصم 10% - استمتع!", "Congratulations! You got 10% off - enjoy!"));
    $("#demo-b-note")?.remove();
    paintPayment();
  };
  const promo = (on) => () => {
    const typed = $("#code").value.trim();
    if (on && typed.toUpperCase() !== CODE) {
      say($(".promo-row"), typed
        ? t(`رمز الخصم غير صحيح. في هذا العرض استخدم ${CODE}.`, `This code is not valid. In this demo use ${CODE}.`)
        : t(`اكتب رمز الخصم أولًا. في هذا العرض: ${CODE}.`, `Enter a promo code first. In this demo: ${CODE}.`), true);
      $("#code").setAttribute("aria-invalid", "true");
      $("#code").focus();
      return false;
    }
    $("#code").removeAttribute("aria-invalid");
    demo.save({ promo: on });
    showPromo(on);
    demo.frame = on ? "W042" : "W041";
    (on ? $("#applied") : $("#apply")).focus();
    return false;
  };
  const chooseMethod = (button) => {
    $$("button.method").forEach((other) => {
      other.classList.toggle("current", other === button);
      other.setAttribute("aria-pressed", String(other === button));
    });
    return false;
  };
  const useCard = (button) => {
    $$(".saved").forEach((card) => {
      const on = card.contains(button);
      card.style.outline = on ? "2px solid #7444a4" : "";
      card.querySelector("button").setAttribute("aria-pressed", String(on));
    });
    return chooseMethod($$("button.method")[3]);
  };
  const editSavedCard = (button) => {
    const title = button.closest(".saved").querySelector(".who > p");
    const box = panel(button, t("تعديل بطاقة تجريبية", "Edit a sample card"));
    const name = box.field(t("اسم حامل البطاقة (تجريبي)", "Cardholder name (sample)"), { value: title.textContent.trim() });
    box.field(t("رقم البطاقة (تجريبي، للقراءة فقط)", "Card number (sample, read only)"), { value: "0000 0000 0000 0000", readOnly: true });
    box.button(t("حفظ", "Save"), () => {
      if (!box.need(name)) return;
      title.textContent = name.value.trim();
      box.close();
    }, true);
  };
  const addBilling = (button) => {
    const box = panel(button, t("إضافة عنوان فوترة", "Add a billing address"));
    const line = box.field(t("العنوان (تجريبي)", "Address (sample)"));
    box.button(t("إضافة", "Add"), () => {
      if (!box.need(line)) return;
      const all = $$("label.address");
      const item = all[all.length - 1].cloneNode(true);
      const name = item.querySelector(".name");
      name.id = `address${all.length + 1}`;
      name.textContent = t(`العنوان ${all.length + 1}`, `Address ${all.length + 1}`);
      item.querySelector("input").setAttribute("aria-labelledby", name.id);
      set(item.querySelector(".street"), line.value.trim());
      all[all.length - 1].after(item);
      item.querySelector("input").checked = true;
      box.close();
    }, true);
  };
  const paymentPage = () => {
    $$("#code, #save-card, input[name=billing]").forEach((field) => {
      field.disabled = false;
      field.removeAttribute("aria-describedby");
    });
    $$(".methods button, .saved-actions button, #apply, #applied").forEach((button) => {
      button.disabled = false;
      button.removeAttribute("aria-describedby");
    });
    gone("#why-method, #why-saved, #why-keep, #why-billing, #why-next, #why-promo");
    set($("#why-cards"), t("لا تُدخل أي أرقام بطاقات في هذا العرض.", "No card numbers are entered in this demo."));
    set($("#preview-note"), t("بيانات تجريبية. لا يُرسل أي شيء ولا يُدفع أي مال.", "Sample data. Nothing is sent and no money is taken."));
    badge();
    arabicApplied();
    cardNumber($(".number-input"));
    /* The design draws the writing mark of this field as a letter. */
    const expiry = $("input.active");
    if (expiry) expiry.value = expiry.value.replace("|", "");
    dress('[dir="ltr"] .field .number-input { justify-content: flex-start; }');
    $("#code").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      /* Else the same key press also lands on the "Code applied" button, which takes the focus and removes the code. */
      event.preventDefault();
      if (!$("#apply").hidden) $("#apply").click();
    });
    /* A code applied earlier stays applied; the page then shows its W042 state. */
    const on = demo.frame === "W042" || !!demo.read().promo;
    showPromo(on);
    if (on) demo.frame = "W042";
  };
  /* What pays: a wallet by its place among the methods, or a saved card by its place. Nothing pressed is the first card, as the design's receipt has it. */
  const LAST_DIGITS = ["9980", "1244"];
  const WALLETS = [["جوجل باي", "Google Pay", "w041-google"], ["أبل باي", "Apple Pay", "w041-apple"], ["باي بال", "PayPal", "w041-paypal"]];
  const payer = () => {
    const wallet = $$("button.method").findIndex((method) => method.classList.contains("current"));
    if (WALLETS[wallet]) return { wallet };
    return { card: Math.max(0, $$(".saved").findIndex((card) => card.querySelector("button[aria-pressed=true]"))) };
  };
  const makeOrder = (id, items, discounted) => ({ id, items, promo: discounted, shipping: demo.read().shipping || "standard", address: shipTo(), pickup: demo.read().pickup, ...totals(items, discounted) });
  const pay = (button) => {
    const items = buying();
    if (!items.length) {
      emptyNote(button);
      return false;
    }
    const orders = demo.read().orders || [];
    const order = { ...makeOrder(`DEMO-${201 + orders.length}`, items, promoShown), payer: payer() };
    demo.save({ orders: [order, ...orders], basket: bag().filter((item) => item.off), paid: true, promo: false, lastOrder: order.id });
    return true;
  };
  /* The order just paid, or the drawn basket as an order when W043 or W044 is opened on its own. */
  const lastOrder = () =>
    (demo.read().orders || []).find((order) => order.id === demo.read().lastOrder)
      ?? makeOrder("DEMO-200", buying().length ? buying() : DRAWN.filter((item) => !item.off), !!demo.read().promo);
  const trackOrder = () => {
    const order = lastOrder();
    const orders = demo.read().orders || [];
    if (!orders.some((entry) => entry.id === order.id)) demo.save({ orders: [order, ...orders], lastOrder: order.id });
    demo.save({ openOrder: { number: order.id, state: "pending" } });
  };
  const processing = () => {
    const order = lastOrder();
    const summary = $("#processing .summary");
    const items = order.items.reduce((sum, item) => sum + (item.qty || 1), 0);
    set(summary.querySelector(".row.subtotal dt span"), t(`المجموع الفرعي (${itemsWord(items)})`, `Subtotal (${itemsWord(items)})`));
    set(summary.querySelector(".row.subtotal bdi"), money(order.subtotal));
    set(summary.querySelector(".row.good:not(.ruled) bdi"), money(order.discount ? -order.discount : 0));
    set(summary.querySelector(".row.good.ruled bdi"), freeOr(order.fee));
    set(summary.querySelector(".row.total bdi"), money(order.total));
    /* The drawn promo box names another discount. */
    if (!order.promo) gone("#processing .promo");
    else set($("#processing .success span"), t("مبروك! حصلت على خصم 10% - استمتع!", "Congratulations! You got 10% off - enjoy!"));
    arabicApplied();
  };
  const receipt = () => {
    const order = lastOrder();
    gone("#actions-reason");
    /* Room to scroll, so that the Demo guide button does not sit on "Back to home". */
    $(".actions-bar").style.paddingBlockEnd = "72px";
    const product = $("#receipt .product");
    picture(product.querySelector(".shot"), pictureOf(order.items[0]), WHITE);
    product.querySelector(".order-id").lastChild.textContent = ` ${order.id}`;
    set(product.querySelector("h2"), order.items.map(nameOf).join(t("، ", ", ")));
    set(product.querySelector(".order-total"), `${t("الإجمالي : ", "Total: ")}${money(order.total)}`);
    const list = $("#receipt .order dl");
    const { wallet, card } = order.payer ?? { card: 0 };
    const paidWith = list.children[0].querySelector("dd");
    if (wallet !== undefined) {
      const [ar, en, mark] = WALLETS[wallet];
      picture(paidWith.querySelector(".mark"), [mark, "contain", ar, en]);
      set(paidWith.querySelector(".holder"), t(ar, en));
      gone("#receipt .order dl .number");
    } else if (card) {
      picture(paidWith.querySelector(".mark"), ["w041-visa", "contain", "فيزا", "Visa"]);
      set(paidWith.querySelector(".holder"), $$(".saved .who > p:first-child")[card]?.textContent);
      set(paidWith.querySelector(".number > span:last-child"), LAST_DIGITS[card]);
    }
    const shipRow = list.children[1];
    const template = shipRow.cloneNode(true);
    set(shipRow.querySelector("dd"), order.shipping === "pickup" ? order.pickup : `${word(order.address?.name)}${t("، ", ", ")}${word(order.address?.line)}`);
    const row = (label, value) => {
      const line = template.cloneNode(true);
      set(line.querySelector("dt"), label);
      set(line.querySelector("dd"), value);
      list.append(line);
    };
    order.items.forEach((item) => row(`${nameOf(item)} × ${item.qty || 1}`, money(cents(item.price) * (item.qty || 1))));
    row(t("المجموع الفرعي", "Subtotal"), money(order.subtotal));
    if (order.discount) row(t("الخصم", "Discount"), money(-order.discount));
    row(t("الشحن", "Shipping"), freeOr(order.fee));
    row(t("الإجمالي", "Total"), money(order.total));
  };
  const paying = ["W041", "W042"];
  const checkout = [
    { from: "W039", on: "#add", after: true, run: () => (dialogFrame(), false), to: "W040", see: "#dialog[open]" },
    { from: "W039", on: ".content > .place button.edit", run: editHere, see: "#dialog[open]" },
    { from: "W039", on: ".content > .place .place-text", run: pickAddress, see: ".content > .place.current" },
    { from: "W039", on: "label.ship.express", native: true, see: "input[value=express]:checked" },
    { from: "W039", on: "label.ship.standard", native: true, see: "input[value=standard]:checked", setup: [() => $("label.ship.express").click()] },
    { from: "W040", on: "#dialog button.save-address", run: saveAddress, to: "W039", see: "body:not(:has(#dialog[open]))", setup: [fill({ first: "Sample", last: "Shopper", full: "Sample street" })] },
    { from: "W040", on: "#close", to: "W039", native: true, see: "body:not(:has(#dialog[open]))" },
    { from: "W039", on: SEGMENT.pickup, run: pickup(true), see: "#demo-stores" },
    { from: "W039", on: SEGMENT.ship, run: pickup(false), see: ".content > .ships", setup: [() => $(SEGMENT.pickup).click()] },
    { from: "W039", on: ".summary button.confirm", to: "W041" },
    { from: "W041", on: "#apply", run: promo(true), to: "W042", see: "#success", setup: [fill({ code: "HAPPYSHOP22" })] },
    { from: "W041", on: "#apply", run: promo(true), see: "#demo-b-note" },
    { from: "W042", on: "#applied", run: promo(false), to: "W041", see: "#apply" },
    { from: paying, on: ".summary button.confirm", run: pay, to: "W043" },
    { from: paying, on: ".methods button.method", run: chooseMethod, see: "button.method.current" },
    { from: paying, on: ".saved-actions button:has([data-copy=use])", run: useCard, see: ".saved button[aria-pressed=true]" },
    opens(paying, ".saved-actions button:has([data-copy=edit])", editSavedCard),
    opens(paying, ".billing-head button.add", addBilling),
    { from: paying, on: "label.address", native: true, see: "label.address input:checked" },
    /* The new W043 and W044 pages draw no way between each other: paying moves on by itself. */
    { from: "W044", on: ".actions-bar button.home", to: "W001" },
    { from: "W044", on: ".actions-bar button.track", run: trackOrder, to: "W047" },
  ];

  /* ---------- Account side menu and headers, W045-W051 ---------- */
  /* W045, W046 and W049-W051 share one account menu; the order pages W047 and W048 have their own. */
  const account45 = ["W047", "W048"];
  const shared = ["W045", "W046", "W049", "W050", "W051"];
  const menu = [
    ["W045", [/My account/, /حسابي/], "account"],
    ["W046", [/My orders/, /طلباتي/], "orders"],
    ["W049", [/Payment method/, /طريقة الدفع/], "payment"],
    ["W050", [/My address/, /عنواني/], "address"],
    ["W051", [/Help and support/, /المساعدة والدعم/], "support"],
  ];
  /* On the order pages the current entry is a plain line, not a button; it leads back to the list. */
  const side = menu.flatMap(([to, text, item]) => [
    { from: account45, not: to, on: ".sidebar button, .sidebar li.current:not([aria-current])", text, to },
    { from: shared, not: to, on: `.acc-side .acc-item[data-item="${item}"]`, to },
  ]);
  const signOut = [/Sign out/, /تسجيل الخروج/];
  const cartFrame = () => (bag().length ? "W036" : "W008");
  side.push(
    { from: account45, on: ".sidebar button", text: signOut, to: "W004" },
    { from: shared, on: ".acc-side .acc-logout", to: "W004" },
    /* The order pages carry their own plain header, not the shop's. */
    { from: account45, on: ".storefront .search button", to: "W003", widths: [700, 9999] },
    { from: account45, on: ".storefront input[type=search]", to: "W005" },
    { from: account45, on: ".storefront .wordmark", to: "W001" },
    { from: account45, on: ".breadcrumbs span:first-child", to: "W001" },
    { from: shared, on: ".acc-crumbs span:first-child", to: "W001" },
  );
  /* These account pages carry the shop's header; it behaves as on the shop's own pages (W051 is covered there). */
  const headed = ["W045", "W046", "W049", "W050"];
  side.push(
    { from: headed, on: ".store-header .logo", to: "W001" },
    { from: headed, on: ".store-header #language", to: "W010" },
    { from: headed, on: ".store-header .category", to: "W003" },
    { from: headed, on: ".store-header .search-field", to: () => (demo.read().searched ? "W007" : "W005") },
    { from: headed, on: '.store-header [data-label="cart"]', to: cartFrame },
    { from: headed, on: ".store-header #bell-button", to: "W009" },
    { from: headed, on: ".store-header #profile-button", to: "W002" },
  );

  /* ---------- Profile, W045 ---------- */
  const resetProfile = () => {
    $$(".pf-form input").forEach((input) => (input.value = (demo.lang === "en" && input.dataset.en) || input.defaultValue));
    $$(".pf-form select").forEach((select) => (select.selectedIndex = 0));
    say($(".pf-actions"), t("أُعيدت البيانات التجريبية.", "The sample details are back."));
    return false;
  };
  const saveProfile = () => {
    const name = $("#name");
    const missing = !name.value.trim();
    name.setAttribute("aria-invalid", String(missing));
    if (missing) name.focus();
    say($(".pf-actions"), missing ? t("الاسم الكامل مطلوب.", "The full name is needed.") : t("حُفظ التعديل في هذا العرض فقط.", "Saved in this demo only."), missing);
    return false;
  };
  /* The first is the same photo as in the header. */
  const AVATARS = [["", "", "الصورة", "Photo"], ["●", "#d5e3f7", "دائرة", "Circle"], ["■", "#d8ead9", "مربع", "Square"], ["▲", "#f3e2c7", "مثلث", "Triangle"]];
  const paintAvatar = () => {
    const [mark, colour] = AVATARS[demo.read().avatar || 0];
    const avatar = $(".avatar");
    avatar.getAttributeNames().filter((name) => name === "style" || name.startsWith("data-")).forEach((name) => avatar.removeAttribute(name));
    avatar.textContent = mark;
    if (!mark) return picture(avatar, ["p001", "cover", "صورة الحساب", "Profile photo"]);
    Object.assign(avatar.style, { background: colour, color: "#161524", display: "grid", placeItems: "center", fontSize: "32px" });
  };
  const changePhoto = (button) => {
    const box = panel(button, t("اختر صورة رمزية تجريبية", "Choose a sample avatar"));
    const radios = box.radios(t("لا تُرفع أي ملفات", "No files are uploaded"), AVATARS.map(([mark, , ar, en], index) => [String(index), `${mark} ${t(ar, en)}`]), String(demo.read().avatar || 0));
    box.button(t("استخدم هذه", "Use this one"), () => {
      demo.save({ avatar: Number(radios.find((radio) => radio.checked)?.value || 0) });
      paintAvatar();
      box.close();
    }, true);
  };

  /* ---------- Orders W046-W048 ---------- */
  const cancelled = () => demo.read().cancelled || [];
  const STAGES = ["pending", "packing", "shipped", "completed"];
  const markCancelled = (article) => {
    const chip = article.querySelector(".chip");
    chip.className = "chip cancelled";
    set(chip.querySelector("span"), t("ملغى", "Cancelled"));
    article.querySelector(".order-buttons button.cancel")?.remove();
  };
  /* Shows the rows of one status, and says so when there are none. */
  const showOnly = (wanted) => {
    let shown = 0;
    for (const row of $$(".orders > li")) {
      row.hidden = wanted !== "all" && !row.querySelector(`.chip.${wanted}`);
      if (!row.hidden) shown += 1;
    }
    let none = $(".panel-body .empty");
    if (!none) {
      none = make("p", "", null, "empty");
      $(".orders").after(none);
    }
    none.textContent = shown ? "" : t("لا توجد طلبات بهذه الحالة.", "No orders with this status.");
    none.hidden = !!shown;
  };
  const filterOrders = (link) => {
    /* Each status also has its own file, which holds only its sample rows: from there, open the file asked for. */
    if (!/-all(\.html)?$/.test(location.pathname)) {
      location.assign(link.href);
      return false;
    }
    $$(".tabs a").forEach((other) => (other === link ? other.setAttribute("aria-current", "page") : other.removeAttribute("aria-current")));
    showOnly(link.dataset.status);
    return false;
  };
  const ordersPage = () => {
    accountShell();
    gone(".order-buttons .why");
    const list = $(".orders");
    if (!list) return;
    $$(".item-total", list).forEach((total) => set(total, `${t("الإجمالي : ", "Total: ")}${money(141518)}`));
    const template = list.firstElementChild.cloneNode(true);
    for (const order of [...(demo.read().orders || [])].reverse()) {
      const row = template.cloneNode(true);
      row.querySelector("article").setAttribute("aria-labelledby", order.id);
      const heading = row.querySelector("h2");
      heading.id = order.id;
      set(heading, `${t("رقم التعريف : #", "Order ID: #")}${order.id}`);
      set(row.querySelector(".order-date"), t("طلب تجريبي جديد", "New sample order"));
      const chip = row.querySelector(".chip");
      chip.className = "chip pending";
      set(chip.querySelector("span"), t("انتظار", "Pending"));
      set(row.querySelector(".shop [data-copy=shop]"), sellerNames(order.items));
      picture(row.querySelector(".shop-mark"), ...sellerOf(order.items[0]).slice(1));
      picture(row.querySelector(".item-picture"), pictureOf(order.items[0]), WHITE);
      set(row.querySelector(".item-name"), order.items.map((item) => `${nameOf(item)} × ${item.qty}`).join("، "));
      set(row.querySelector(".item-total"), `${t("الإجمالي : ", "Total: ")}${money(order.total)}`);
      set(row.querySelector(".ship-to"), order.shipping === "pickup" ? order.pickup : `${t("الشحن إلى", "Shipping to")} : ${word(order.address?.name)}`);
      const first = row.querySelector(".order-buttons button");
      first.className = "cancel";
      first.textContent = t("إلغاء الطلب", "Cancel order");
      list.prepend(row);
    }
    $$(".orders article").filter((article) => cancelled().includes(article.getAttribute("aria-labelledby"))).forEach(markCancelled);
    set($(".acc-count bdi"), String(list.children.length));
    $$(".orders button.review").filter((button) => (demo.read().reviews || {})[button.closest("article").getAttribute("aria-labelledby")]).forEach((button) => (button.textContent = t("عرض التقييم", "Your review")));
    const tab = $(".tabs a[aria-current=page]");
    if (tab && tab.dataset.status !== "all") showOnly(tab.dataset.status);
  };
  const openOrder = (button) => {
    const article = button.closest("article");
    const chip = article.querySelector(".chip");
    demo.save({ openOrder: { number: article.getAttribute("aria-labelledby"), state: STAGES.find((name) => chip.classList.contains(name)) || "cancelled" } });
  };
  const cancelInList = (button) => {
    const article = button.closest("article");
    demo.save({ cancelled: [...cancelled(), article.getAttribute("aria-labelledby")] });
    markCancelled(article);
    return false;
  };
  const showCancelled = () => {
    set($(".metadata dd"), t("ملغى", "Cancelled"));
    $(".metadata dd").dataset.cancelled = "1";
    $(".progress")?.remove();
    set($(".cancel-note"), t("أُلغي هذا الطلب التجريبي.", "This sample order was cancelled."));
    $$(".stacked button").find((button) => /Cancel order|إلغاء الطلب/.test(button.textContent))?.remove();
  };
  /* The four orders that the list draws share one number, one total and one address. The picture of each row is among its
     goods. Every set of goods costs 1,768.97, and 20% off that gives the 1,415.18 of the list. */
  const goods = (ar, en, price, ...tags) => ({ name: [ar, en], price, qty: 1, tags });
  const BLACK = ["أسود", "Black"];
  const AIR = goods("ماك بوك إير 13 بوصة من آبل بشريحة M4، ذاكرة 16 جيجابايت", "Apple MacBook Air 13-inch with M4 chip, 16 GB memory", 849.99, ["فضي", "Silver"], ["256 جيجابايت", "256 GB"]);
  const IPHONE = goods("هاتف آيفون 16 من آبل", "Apple iPhone 16", 799, ["أزرق", "Blue"], ["128 جيجابايت", "128 GB"]);
  const LISTED = {
    pending: [AIR, goods("ساعة آبل سيريس 10 مع حزام رياضي", "Apple Watch Series 10 with sport loop", 399.99, ["ذهبي وردي", "Rose gold"], ["46 مم", "46 mm"]), goods("سماعات رأس إيربودز ماكس من آبل", "Apple AirPods Max headphones", 518.99, BLACK)],
    packing: [AIR, IPHONE, goods("سماعات أذن إيربودز من آبل", "Apple AirPods earphones", 119.98, ["أبيض", "White"])],
    shipped: [AIR, goods("سماعة ألعاب لاسلكية بميكروفون", "Wireless gaming headset with microphone", 119.98, BLACK), IPHONE],
    completed: [AIR, goods("فأرة لوجيتك MX Master 3 اللاسلكية", "Logitech MX Master 3 wireless mouse", 119.98, BLACK), IPHONE],
  };
  const LISTED_SUMS = { subtotal: 186424, saving: 9527, discount: 35379, total: 141518 };
  /* W047 shows an order until it ships, W048 from then on. Opened without such an order, each shows its row of the list. */
  const SHOWS = { W047: ["pending", "packing", "cancelled"], W048: ["shipped", "completed"] };
  const opened = () => {
    const open = demo.read().openOrder;
    if (open && SHOWS[demo.frame].includes(open.state)) return open;
    return demo.frame === "W047" ? { number: "order-0", state: "pending" } : { number: "order-3", state: "shipped" };
  };
  /* The gallery draws the body of these two pages plainly. This gives it the design's tiles, tags and buttons. */
  const ORDER_STYLE = `
    .primary .item { min-height: 0; gap: 16px; padding-block: 8px; border: 0; }
    .item > .parcel { flex: 0 0 124px; height: 124px; }
    .item > div { display: grid; gap: 8px; min-width: 0; }
    .item .price { color: var(--accent); font-weight: 700; }
    .tags { display: flex; flex-wrap: wrap; gap: 8px; font-size: .8125rem; }
    .tags span, .pill { padding: 2px 12px; border: 1px solid var(--line); border-radius: 999px; }
    .merchant { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
    .merchant .mark { width: 24px; height: 24px; }
    .merchant svg { color: #12813f; }
    .identity .pill { flex: none; margin-inline-start: auto; border: 0; background: #ecebfd; color: #3f37a9; font-size: .8125rem; }
    .good dd { color: #12813f; }
    .rows .total dd { color: var(--accent); }
    .stacked button, .shipment button, .driver button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border-color: transparent; background: var(--subtle); color: #1f242e; font-weight: 700; cursor: pointer; }
    .stacked .chat { background: var(--accent); color: #fff; }
    .stacked .cancel { background: #fef1ef; color: #b3261e; }
    .shipment { border-color: #8fe0ab; background: linear-gradient(#def7e6, #fff 70%); }
    .shipment button { background: #0c0a20; color: #fff; }
    .driver .parcel { border-radius: 50%; }
    @media (max-width: 700px) { .item > .parcel { flex-basis: 88px; height: 88px; } }`;
  const drawing = (paths, size, view = 20) => {
    const holder = make("span");
    holder.innerHTML = `<svg viewBox="0 0 ${view} ${view}" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    return holder.firstElementChild;
  };
  const SEAL = '<path fill="currentColor" stroke="none" d="M10 1.2 12.4 2.8l2.8.1 1 2.7 2.2 1.7L17.6 10l.8 2.7-2.2 1.7-1 2.7-2.8.1L10 18.8l-2.4-1.6-2.8-.1-1-2.7-2.2-1.7.8-2.7-.8-2.7 2.2-1.7 1-2.7 2.8-.1z"/><path stroke="#fff" stroke-width="2" d="m6.8 10.2 2.3 2.3 4.2-4.6"/>';
  const BUBBLE = '<path d="M10 2.5a7.5 7.5 0 0 0-6.5 11.2l-.9 3.7 3.7-.9A7.5 7.5 0 1 0 10 2.5Z"/><path stroke-width="2" d="M6.8 10h.01M10 10h.01M13.2 10h.01"/>';
  const HANDSET = '<path d="M6.3 2.8H4A1.4 1.4 0 0 0 2.6 4.3c.5 6.9 6.2 12.6 13.1 13.1a1.4 1.4 0 0 0 1.5-1.4v-2.3l-3.6-1.4-1.6 1.6a11.6 11.6 0 0 1-5.7-5.7l1.6-1.6z"/>';
  /* A title with quiet lines under it, beside a drawn mark. The last line, a phone number, reads left to right. */
  const lines = (title, text, phone) => {
    const box = make("div");
    make("strong", title, box);
    if (text) make("p", text, box, "muted");
    if (phone) make("bdi", phone, make("p", "", box, "muted")).dir = "ltr";
    return box;
  };
  const stageAt = (stage) => {
    $$(".progress li").forEach((li, index) => (index === stage ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current")));
    set($(".metadata dd"), $$(".progress li")[stage].textContent);
  };
  const orderPage = () => {
    dress(ORDER_STYLE);
    set($("#scope"), t("طلب تجريبي. لا يُرسل أي شيء.", "Sample order. Nothing is sent."));
    const open = opened();
    const order = (demo.read().orders || []).find((entry) => entry.id === open.number);
    const items = order?.items ?? LISTED[open.state] ?? LISTED.pending;
    const list = $(".items");
    const template = list.firstElementChild;
    list.replaceChildren(...items.map((item) => {
      const line = template.cloneNode(true);
      const [tags, price] = $$("p", line);
      set(line.querySelector("strong"), nameOf(item));
      price.className = "price";
      price.replaceChildren(make("bdi", `${item.qty || 1} × ${money(cents(item.price))}`));
      tags.className = "tags";
      tags.replaceChildren(...(item.tags || []).map((tag) => make("span", word(tag))));
      line.querySelector("div").prepend(tags);
      if (!item.tags) tags.remove();
      picture(line.querySelector(".parcel"), pictureOf(item), TILE);
      return line;
    }));
    const count = items.reduce((sum, item) => sum + (item.qty || 1), 0);
    set($("#items-heading"), t(`عناصر الطلب (${count})`, `Order items (${count})`));
    const mark = make("span", "", null, "mark");
    $("#items-heading + .merchant").replaceChildren(mark, make("span", order ? sellerNames(order.items) : t("متجر أبل الرسمي", "Official Apple Store")), drawing(SEAL, 14));
    if (order) picture(mark, ...sellerOf(order.items[0]).slice(1));
    else picture(mark, ["w046-apple", "contain", "شعار أبل", "Apple logo"]);

    const rows = $("#summary-heading + dl");
    rows.replaceChildren();
    const row = (label, value, className) => {
      const line = make("div", "", rows, className);
      make("dt", label, line);
      make("bdi", value, make("dd", "", line));
    };
    const sums = order ?? LISTED_SUMS;
    row(t(`المجموع الفرعي (${itemsWord(count)})`, `Subtotal (${itemsWord(count)})`), money(sums.subtotal));
    if (sums.saving) row(t("التوفير", "Savings"), money(-sums.saving), "good");
    row(t("الشحن", "Shipping"), freeOr(sums.fee), "good");
    if (sums.discount) row(order ? t("الخصم", "Discount") : t("خصم 20%", "20% discount"), money(-sums.discount));
    row(t("الإجمالي", "Total"), money(sums.total), "total");

    set($("#about-heading + .identity bdi"), `#${order ? order.id : "ORD-27102025HS"}`);
    if (!order) {
      set($("#about-heading + .identity .muted"), t("موعد الوصول المتوقع يوم السبت، 30 أكتوبر 2025", "Expected arrival: Saturday, 30 October 2025"));
      set($$(".metadata dd")[1], t("20 أكتوبر 2025، 8:10 صباحًا", "20 October 2025, 8:10 am"));
    }
    const paid = $("#payment-heading + .identity");
    const { wallet, card } = order?.payer ?? { card: 0 };
    if (wallet !== undefined) {
      const [ar, en, mark] = WALLETS[wallet];
      paid.querySelector("p").replaceWith(lines(t(ar, en)));
      picture(paid.querySelector(".parcel"), [mark, "60% auto", ar, en]);
    } else {
      paid.querySelector("p").replaceWith(lines(t("بطاقة ائتمان", "Credit card"), `${card ? t("حامل البطاقة الثانية", "Second cardholder") : t("متسوق سوقك", "Souqak shopper")} •••• ${LAST_DIGITS[card]}`));
      make("span", card ? t("فيزا", "Visa") : t("ماستركارد", "Mastercard"), paid, "pill");
    }
    $("#address-heading + .identity > div").replaceWith(
      !order ? lines(t("متسوق سوقك", "Souqak shopper"), t("جنوب جاكرتا، كيبوياران بارو، إندونيسيا", "South Jakarta, Kebayoran Baru, Indonesia"), "(+62) 812-0000-0000")
        : order.shipping === "pickup" ? lines(t("استلام من المتجر", "Store pickup"), order.pickup)
          : lines(word(order.address?.name), word(order.address?.line), order.address?.phone));

    const [chatButton, cancelButton] = $$(".stacked button");
    chatButton.classList.add("chat");
    chatButton.prepend(drawing(BUBBLE, 20));
    cancelButton?.classList.add("cancel");
    stageAt(Math.max(0, STAGES.indexOf(open.state)));
    if (demo.frame === "W048") {
      const driver = $(".driver .identity p");
      driver.replaceWith(lines(driver.textContent, "", "(+62) 821-0000-0000"));
      $$(".driver button").forEach((button, i) => button.prepend(drawing(i ? HANDSET : BUBBLE, 20)));
      if (open.state === "completed") delivered(t("تم تسليم طلبك.", "Your order was delivered."), t("وصلت كل العناصر.", "All the items have arrived."));
    } else if (open.state === "cancelled" || cancelled().includes(open.number)) showCancelled();
    else if (open.state !== "pending") {
      cancelButton?.remove();
      gone(".cancel-note");
    }
  };
  const cancelOrder = () => {
    demo.save({ cancelled: [...cancelled(), opened().number] });
    showCancelled();
    return false;
  };
  const delivered = (title, text) => {
    set($("#shipment-heading"), title);
    set($("#shipment-heading + p"), text);
    $(".shipment .actions").remove();
    stageAt(STAGES.length - 1);
  };
  const received = () => {
    delivered(t("أكدت استلام الطلب.", "You confirmed receipt."), t("طلب تجريبي: لم يُرسل شيء.", "Sample order: nothing was sent."));
    return false;
  };
  const chat = (who, title) => (button) => {
    const box = panel(button, title());
    const log = make("ul", "", box.body);
    Object.assign(log.style, { listStyle: "none", margin: "0 0 10px", padding: "0", maxHeight: "30vh", overflow: "auto" });
    log.setAttribute("aria-live", "polite");
    const add = (speaker, words) => make("li", `${speaker}: ${words}`, log);
    const other = who === "driver" ? t("السائق (تجريبي)", "Driver (sample)") : t("المتجر (تجريبي)", "Store (sample)");
    add(other, t("مرحبًا، كيف أساعدك؟", "Hello, how can I help?"));
    for (const words of (demo.read().chats || {})[who] || []) add(t("أنت", "You"), words);
    const message = box.field(t("رسالتك", "Your message"));
    box.say(t("محادثة تجريبية: لا يُرسل أي شيء.", "Sample chat: nothing is sent."));
    box.button(t("إرسال", "Send"), () => {
      if (!box.need(message)) return;
      const words = message.value.trim();
      const chats = demo.read().chats || {};
      demo.save({ chats: { ...chats, [who]: [...(chats[who] || []), words] } });
      add(t("أنت", "You"), words);
      message.value = "";
      box.say(t("أُضيفت إلى المحادثة التجريبية. لم يُرسل شيء.", "Added to the sample chat. Nothing was sent."));
      message.focus();
    }, true);
  };
  const driverChat = chat("driver", () => t("محادثة السائق", "Chat with the driver"));
  const storeChat = chat("store", () => t("محادثة المتجر", "Chat with the store"));
  const callDriver = (button) => {
    const box = panel(button, t("اتصال تجريبي", "Sample call"));
    box.text(t("هذه شاشة اتصال تجريبية. لا يُجرى أي اتصال.", "This is a sample call screen. No call is made."));
  };
  const review = (button) => {
    const number = button.closest("article").getAttribute("aria-labelledby");
    const before = (demo.read().reviews || {})[number];
    const box = panel(button, t("تقييم الطلب", "Review the order"));
    const radios = box.radios(t("التقييم من 5", "Rating out of 5"), [1, 2, 3, 4, 5].map((n) => [String(n), "★".repeat(n)]), before?.stars);
    const words = box.field(t("رأيك (اختياري)", "Your comment (optional)"), { area: true, value: before?.words || "" });
    box.button(t("حفظ التقييم", "Save the review"), () => {
      const stars = radios.find((radio) => radio.checked)?.value;
      if (!stars) {
        box.say(t("اختر عدد النجوم.", "Choose a number of stars."), true);
        return radios[0].focus();
      }
      demo.save({ reviews: { ...demo.read().reviews, [number]: { stars, words: words.value.trim() } } });
      button.textContent = t("عرض التقييم", "Your review");
      box.close();
    }, true);
  };

  /* ---------- Payment methods, W049 ---------- */
  let cardTemplate;
  let connectTemplate;
  let linkedTemplate;
  const cardCount = () => {
    const count = $$("li.pay-card").length;
    set($("#saved-title"), t(`بطاقتك المحفوظة (${count})`, `Your saved cards (${count})`));
  };
  const nameCard = (card) => {
    const title = card.querySelector("h3").textContent.trim();
    card.querySelector("button.edit").setAttribute("aria-label", t(`تعديل ${title}`, `Edit ${title}`));
    card.querySelector("button.remove").setAttribute("aria-label", t(`حذف ${title}`, `Delete ${title}`));
  };
  const cardForm = (button, card) => {
    const box = panel(button, card ? t("تعديل بطاقة تجريبية", "Edit a sample card") : t("إضافة بطاقة تجريبية", "Add a sample card"));
    const holder = card?.querySelector(".holder");
    const name = box.field(t("اسم حامل البطاقة (تجريبي)", "Cardholder name (sample)"), { value: holder?.textContent.trim() || t("حامل تجريبي", "Sample cardholder") });
    box.field(t("رقم البطاقة (تجريبي، للقراءة فقط)", "Card number (sample, read only)"), { value: "0000 0000 0000 0000", readOnly: true });
    box.field(t("تاريخ الانتهاء (تجريبي)", "Expiry (sample)"), { value: "12/30", readOnly: true });
    box.button(t("حفظ", "Save"), () => {
      if (!box.need(name)) return;
      if (card) holder.textContent = name.value.trim();
      else {
        const added = cardTemplate.cloneNode(true);
        const number = $$("li.pay-card").length + 1;
        set(added.querySelector("h3"), t(`بطاقة تجريبية ${number}`, `Sample card ${number}`));
        set(added.querySelector(".holder"), name.value.trim());
        set(added.querySelector(".number span"), "0000");
        nameCard(added);
        $("ul.cards li.add").before(added);
        cardCount();
      }
      box.close();
    }, true);
  };
  const removeCard = (button) => {
    button.closest("li.pay-card").remove();
    cardCount();
    $("button.add-card").focus();
    return false;
  };
  const linked = (wallet, on) => {
    set(wallet.querySelector(".wallet-text p"), on ? t("حساب تجريبي مرتبط", "Sample linked account") : t("غير مرتبط", "Not linked"));
    const buttons = (on ? linkedTemplate : connectTemplate).cloneNode(true);
    const name = wallet.querySelector("h3").textContent.trim();
    $$("button", buttons).forEach((button) => button.setAttribute("aria-label", `${button.textContent.trim()}: ${name}`));
    wallet.querySelector(".wallet-buttons").replaceWith(buttons);
    buttons.firstElementChild.focus();
  };
  const disconnect = (button) => {
    linked(button.closest("li.wallet"), false);
    return false;
  };
  const wallet = (button) => {
    const item = button.closest("li.wallet");
    const name = item.querySelector("h3").textContent.trim();
    const connect = button.classList.contains("connect");
    const box = panel(button, connect ? t(`ربط ${name}`, `Connect ${name}`) : t(`إدارة ${name}`, `Manage ${name}`));
    if (connect) {
      box.text(t("خطوة تجريبية: لا يُربط أي حساب حقيقي.", "A sample step: no real account is connected."));
      /* After the panel has closed, so that the keyboard lands on the wallet's new button. */
      box.button(t("ربط تجريبي", "Link (sample)"), () => box.close(() => linked(item, true)), true);
    } else {
      box.text(item.querySelector(".wallet-text p").textContent.trim());
      box.button(t("اجعله المفضل في العرض", "Prefer it in this demo"), () => box.say(t(`${name} هو المفضل في هذا العرض.`, `${name} is preferred in this demo.`)), true);
    }
  };
  /* The shared header and account menu of W049 and W051 carry notes that the demo makes untrue. */
  const accountShell = () => {
    gone("#acc-why, #acc-out-why");
    const search = $(".store-header .search-field input");
    search?.removeAttribute("aria-disabled");
    search?.removeAttribute("aria-describedby");
  };
  const paymentMethods = () => {
    accountShell();
    gone("[id^=why-]");
    set($("#preview-note"), t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));
    /* The flowers and the shine of the design's cards. */
    dress(`
      .card-face { isolation: isolate; overflow: hidden; background-image: linear-gradient(115deg, #ffffff30, #ffffff08 45%, transparent 70%); }
      .card-face > .flowers { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; color: #fff; opacity: .13; mask-image: linear-gradient(transparent 20%, #000 60%); }`);
    for (const face of $$(".card-face")) {
      const flowers = drawing('<defs><pattern id="flowers" width="36" height="36" patternUnits="userSpaceOnUse"><circle cx="18" cy="10" r="8"/><circle cx="18" cy="26" r="8"/><circle cx="10" cy="18" r="8"/><circle cx="26" cy="18" r="8"/></pattern></defs><rect width="100%" height="100%" fill="url(#flowers)" stroke="none"/>', 100);
      flowers.removeAttribute("viewBox");
      flowers.classList.add("flowers");
      face.prepend(flowers);
      cardNumber(face.querySelector(".number"));
    }
    cardTemplate = $("li.pay-card").cloneNode(true);
    cardTemplate.querySelector(".why")?.remove();
    linkedTemplate = $("button.manage").parentElement.cloneNode(true);
    connectTemplate = $("button.connect").parentElement.cloneNode(true);
    for (const template of [cardTemplate, linkedTemplate, connectTemplate]) {
      $$("button", template).forEach((button) => {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.removeAttribute("aria-describedby");
      });
    }
  };

  /* ---------- Addresses, W050 ---------- */
  let cardMarkup;
  let defaultChip;
  const addressCards = () => {
    const list = $("ul.addresses");
    cardMarkup ??= $(".address-card:has(.press.make)", list).cloneNode(true);
    defaultChip ??= $(".address-card .chip", list).cloneNode(true);
    $$(".address-card", list).forEach((card) => card.remove());
    for (const address of addresses()) {
      const card = cardMarkup.cloneNode(true);
      card.dataset.id = address.id;
      set(card.querySelector("h3"), word(address.name));
      set(card.querySelector(".where span"), word(address.line));
      const phone = card.querySelector(".line bdi");
      if (address.phone) set(phone, address.phone);
      else phone.closest(".line").remove();
      card.querySelector(".why")?.remove();
      const makeDefault = card.querySelector(".press.make");
      if (address.id === defaultId()) {
        const chip = defaultChip.cloneNode(true);
        chip.lang = demo.lang;
        chip.dir = document.documentElement.dir;
        chip.textContent = t("افتراضي", "Default");
        card.querySelector(".name-row").append(chip);
        makeDefault.remove();
      } else {
        makeDefault.textContent = t("تعيين كافتراضي", "Set as default");
        makeDefault.setAttribute("aria-label", `${makeDefault.textContent}: ${word(address.name)}`);
      }
      card.querySelector(".press.edit").setAttribute("aria-label", t(`تعديل: ${word(address.name)}`, `Edit: ${word(address.name)}`));
      card.querySelector("button.remove").setAttribute("aria-label", t(`حذف العنوان: ${word(address.name)}`, `Delete address: ${word(address.name)}`));
      $$("button", card).forEach((button) => {
        button.removeAttribute("aria-disabled");
        button.removeAttribute("aria-describedby");
      });
      list.insertBefore(card, $("li.add", list));
    }
    set($("#count-title"), t(`عنوانك (${addresses().length})`, `Your addresses (${addresses().length})`));
  };
  const deleteAddress = (button) => {
    const id = button.closest(".address-card").dataset.id;
    demo.save({ addresses: addresses().filter((a) => a.id !== id) });
    addressCards();
    $(".add-card").focus();
    return false;
  };
  const makeDefault = (button) => {
    const id = button.closest(".address-card").dataset.id;
    demo.save({ defaultAddress: id, shipTo: id });
    addressCards();
    $(`.address-card[data-id="${CSS.escape(id)}"] .press.edit`).focus();
    return false;
  };
  const editThere = (button) => demo.save({ editing: button.closest(".address-card").dataset.id });

  /* ---------- Help, W051 ---------- */
  const HELP = [
    [["متى يصل طلبي؟", "When does my order arrive?"], ["يظهر موعد التوصيل المتوقع في تفاصيل الطلب.", "The expected date is shown in the order details."]],
    [["كيف ألغي طلبًا؟", "How do I cancel an order?"], ["يمكن الإلغاء قبل تأكيد البائع، من تفاصيل الطلب.", "Before the seller confirms, from the order details."]],
    [["كيف أغيّر كلمة المرور؟", "How do I change my password?"], ["من صفحة حسابي، اختر إعادة تعيين كلمة المرور.", "On My account, choose Reset password."]],
    [["لا أستطيع الدخول", "I cannot sign in"], ["استخدم رابط نسيت كلمة المرور في صفحة الدخول.", "Use the Forgot password link on the sign-in page."]],
    [["كيف أرجع منتجًا؟", "How do I return a product?"], ["تواصل مع المتجر من تفاصيل الطلب.", "Contact the store from the order details."]],
    [["ما طرق الدفع؟", "Which payment methods are there?"], ["تظهر في صفحة طريقة الدفع. هذا العرض لا يأخذ أي مال.", "They are on the Payment methods page. This demo takes no money."]],
  ];
  const helpTopic = (button) => {
    const index = $$("button.see").indexOf(button);
    const box = panel(button, button.closest(".faq").querySelector("h3").textContent.trim());
    for (const [question, answer] of [HELP[index], HELP[(index + 1) % HELP.length]]) {
      const entry = make("details", "", box.body);
      const head = make("summary", t(...question), entry);
      Object.assign(head.style, { minHeight: "44px", alignContent: "center", cursor: "pointer" });
      box.text(t(...answer), entry);
    }
  };
  const email = (button) => {
    const box = panel(button, t("رسالة تجريبية للدعم", "Sample message to support"));
    const message = box.field(t("رسالتك", "Your message"), { area: true });
    box.button(t("إرسال تجريبي", "Send a sample"), () => {
      if (box.need(message)) box.say(t("رسالة تجريبية: لم يُرسل أي بريد.", "Sample message: no e-mail was sent."));
    }, true);
  };
  const call = (button) => {
    const box = panel(button, t("اتصال تجريبي", "Sample call"));
    box.text(t("خط الدعم في هذا العرض تجريبي. لا يُجرى أي اتصال.", "The support line in this demo is a sample. No call is made."));
  };

  const actions = ".order-buttons button";
  const pages = [
    { from: "W045", on: "button.pf-press.save", run: saveProfile, see: "#demo-b-note" },
    { from: "W045", on: "button.pf-press.reset", run: resetProfile, see: "#demo-b-note" },
    { from: "W045", on: "button.pf-press.recover", to: "W013" },
    opens("W045", "button.pf-change", changePhoto),
    { from: "W046", on: ".tabs a", run: filterOrders, see: ".tabs a[aria-current=page]" },
    { from: "W046", on: `article:has(.chip.pending, .chip.packing, .chip.cancelled) ${actions}.details`, run: openOrder, to: "W047" },
    { from: "W046", on: `article:has(.chip.shipped, .chip.completed) ${actions}.details`, run: openOrder, to: "W048" },
    { from: "W046", on: `${actions}.cancel`, run: cancelInList, see: ".chip.cancelled" },
    { from: "W046", on: `${actions}.support`, to: "W051" },
    opens("W046", `${actions}.review`, review),
    opens("W046", `${actions}.driver`, driverChat),
    { from: "W047", on: ".stacked button", text: ["Cancel order", "إلغاء الطلب"], run: cancelOrder, see: "[data-cancelled]" },
    opens(["W047", "W048"], ".stacked button", storeChat, { text: ["Chat with store", "الدردشة مع المتجر"] }),
    opens("W048", ".driver button", driverChat, { text: ["Chat with driver", "دردش مع السائق"] }),
    opens("W048", ".driver button", callDriver, { text: ["Call driver", "اتصل بالسائق"] }),
    { from: "W048", on: ".shipment button", run: received, see: "#shipment-heading" },
    { from: "W049", on: "li.pay-card button.remove", run: removeCard, see: "#saved-title" },
    opens("W049", "li.pay-card button.edit", (button) => cardForm(button, button.closest("li"))),
    opens("W049", "button.add-card", (button) => cardForm(button)),
    { from: "W049", on: "li.wallet button.disconnect", run: disconnect, see: "#others-title" },
    opens("W049", "li.wallet button.manage, li.wallet button.connect", wallet),
    { from: "W050", on: ".address-card button.remove", run: deleteAddress, see: "#count-title" },
    { from: "W050", on: ".address-card button.make", run: makeDefault, see: ".address-card .chip" },
    { from: "W050", on: ".address-card button.edit", run: editThere, to: "W040" },
    { from: "W050", on: "button.add-card", run: () => demo.save({ editing: null }), to: "W040" },
    opens("W051", "button.see", helpTopic),
    opens("W051", "section.mail button.reach", email),
    opens("W051", "section.call button.reach", call),
  ];

  const enter = {
    W013: () => { $(".code").dir = "ltr"; },
    W036: basketPage,
    W037: () => {
      const gift = $(".gift input");
      gift.disabled = false;
      gift.removeAttribute("aria-describedby");
      set($(".ship-text p"), word(shipTo()?.name));
      paintSummary(totals([]));
      set($(".cart-head h1"), t(`عرباتك (${itemsWord(0)})`, `Your basket (${itemsWord(0)})`));
      $$(".ship-to button, .summary button.confirm, button.explore").forEach((button) => {
        button.disabled = false;
        button.removeAttribute("aria-describedby");
      });
      gone("[id^=why-]");
    },
    W038: basketPage,
    W039: () => shippingPage(),
    W040: () => shippingPage(),
    W041: paymentPage,
    W042: paymentPage,
    W043: () => {
      processing();
      /* replace, so that Back from the receipt returns to payment and not to the spinner. */
      setTimeout(() => {
        demo.save({ from: "W043" });
        location.replace(demo.address("W044"));
      }, 1500);
    },
    W044: receipt,
    W045: () => {
      accountShell();
      $$(".pf-form input, .pf-form select").forEach((field) => {
        field.readOnly = false;
        field.disabled = false;
        field.removeAttribute("aria-describedby");
      });
      gone("#why-fields, #why-save, #why-photo, #why-recover");
      say($(".pf-actions"), t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample details. Nothing is sent."));
      paintAvatar();
    },
    W046: ordersPage,
    W047: () => {
      gone("#navigation-status, .switch");
      orderPage();
    },
    W048: () => {
      gone("#navigation-status, .switch");
      orderPage();
    },
    W049: paymentMethods,
    W050: () => {
      accountShell();
      gone(".address-body .why");
      $(".add-card").removeAttribute("aria-describedby");
      addressCards();
    },
    W051: () => {
      accountShell();
      gone("#why-mail, #why-call, #why-faq");
    },
  };

  demo.routes({
    rules: [...auth, ...basket, ...checkout, ...side, ...pages],
    /* Each step looks first, so that a page already showing the state is never switched off. */
    open: {
      W038: [() => $("#remove").open || $("#ask").click()],
      W040: [() => $("#dialog").open || $("#add").click()],
    },
    enter,
  });
})();
