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
    const box = panel(button, t("دخول تجريبي", "Sample sign-in"));
    box.text(t(`"${name}" خطوة تجريبية: لا يُستخدم أي حساب حقيقي ولا يُرسل أي شيء.`, `"${name}" is a sample step: no real account is used and nothing is sent.`));
    box.button(t("تابع كمتسوق تجريبي", "Continue as a sample shopper"), () => {
      demo.save({ signedIn: true });
      box.close(() => demo.go("W001"));
    }, true);
  };

  /* ---------- W011-W021 ---------- */
  const signIn = () => {
    if (!filled($("#submit"), ["email", "password"])) return false;
    if ($("#password").value === "wrong") {
      if (demo.frame !== "W012") return true;
      say($("#submit"), t("كلمة المرور غير صحيحة. حاول مرة أخرى.", "Wrong password. Try again."), true);
      return false;
    }
    demo.save({ signedIn: true });
    return true;
  };
  const need = (ids) => (button) => filled(button, ids);
  const account = ["name", "phone", "country", "year", "month", "day", "password"];
  const place = ["postcode", "city", "address"];
  const auth = [
    { from: "W011", on: "#submit", run: signIn, to: () => ($("#password").value === "wrong" ? "W012" : "W001"), setup: [fill({ email: "shopper@example.com", password: "sample-only" })] },
    { from: "W011", on: "#submit", to: "W012", native: true, setup: [fill({ email: "shopper@example.com", password: "wrong" })] },
    { from: "W012", on: "#submit", run: signIn, to: "W001" },
    { from: ["W011", "W012"], on: 'a[href*="frame=w013"]', to: "W013", native: true },
    { from: ["W011", "W012"], on: 'a[href*="frame=w016"]', to: "W016", native: true },
    { from: "W013", on: "a[href*='frame=w011']", to: "W011", native: true },
    { from: "W013", on: "form button.primary", to: "W014", native: true, setup: [() => $$(".code input").forEach((digit, i) => (digit.value = digit.value || String(i)))] },
    { from: "W014", on: "form button.primary", to: "W015", native: true, setup: [fill({ password: "Sample-word1", again: "Sample-word1" })] },
    { from: "W015", on: "a[href*='frame=w011']", to: "W011", native: true },
    { from: "W016", on: "form button.primary", run: need(["email"]), to: "W017", setup: [fill({ email: "shopper@example.com" })] },
    { from: "W016", on: "a[href*='frame=w011']", to: "W011", native: true },
    /* The two business account types start the business sign-up; the shopper continues here. */
    { from: "W017", on: "a.button", text: [/seller/i, /كبائع/], to: "V001" },
    { from: "W017", on: "a.button", text: [/investor/i, /كمستثمر/], to: "I001" },
    { from: "W017", on: "a.button", text: [/shopper/i, /كعميل/], to: "W018", native: true },
    { from: "W018", on: "form button.primary", run: need(account), to: "W019", setup: [fill({ name: "Sample Shopper", phone: "000", country: "sa", year: "2000", month: "01", day: "01", password: "sample-only" })] },
    { from: "W019", on: "form button.primary", run: need(place), to: "W020", setup: [fill({ postcode: "00000", city: "1", address: "Sample street" })] },
    { from: "W020", on: "form button.primary", to: "W021", native: true },
    { from: "W020", on: "a[href*='frame=w021']", to: "W021", native: true },
    { from: "W021", on: ".finish button", run: () => demo.save({ signedIn: true }), to: "W001" },
    opens(["W011", "W012", "W016"], ".social button", provider),
  ];

  /* ---------- Basket, money and orders, shared by every frame below ---------- */
  const SHIPPING = { "same-day": 1299, express: 599, standard: 0, pickup: 0 };
  const usd = new Intl.NumberFormat(demo.lang, { style: "currency", currency: "USD", currencyDisplay: "code" });
  const money = (cents) => usd.format((cents || 0) / 100);
  const word = (value) => (typeof value === "string" ? value : Array.isArray(value) ? value[demo.lang === "ar" ? 0 : 1] ?? "" : value?.[demo.lang] ?? value?.en ?? value?.ar ?? "");
  const nameOf = (item) => word(item.name) || word({ ar: item.nameAr, en: item.nameEn });
  const cents = (price) => Math.round((typeof price === "number" ? price : Number(String(price?.amount ?? price ?? "").replace(/[^\d.]/g, ""))) * 100) || 0;
  const bag = () => demo.read().basket || [];
  /* Lines can be drawn from the shared state only when each one says what it is and what it costs. */
  const priced = () => bag().length > 0 && bag().every((item) => nameOf(item) && cents(item.price) > 0);
  const chosen = () => bag().filter((item) => !item.off);
  const totals = (items) => {
    const state = demo.read();
    const subtotal = items.reduce((sum, item) => sum + cents(item.price) * (item.qty || 1), 0);
    const discount = state.promo ? Math.round(subtotal / 10) : 0;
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
    if (cart?.querySelector(".badge")) cart.querySelector(".badge").textContent = String(count);
  };
  const itemsWord = (count) => t(`${count} عناصر`, count === 1 ? "1 item" : `${count} items`);
  const freeOr = (fee) => (fee ? money(fee) : t("مجاني", "Free"));
  const set = (element, text) => { if (element) element.textContent = text; };
  /* Some of these pages style their notes so that `hidden` alone does not hide them. */
  function gone(selector) {
    $$(selector).forEach((note) => (note.style.display = "none"));
  }

  /* ---------- Addresses, shared by W037, W039, W040 and W050 ---------- */
  const sample = (id, ar, en, streetAr, streetEn, phone) => ({ id, name: { ar, en }, line: { ar: streetAr, en: streetEn }, phone });
  const SAMPLES = [
    sample("home", "عنوان المنزل", "Home address", "10 شارع المثال، حي النموذج، مدينة العرض", "10 Example Street, Sample District, Demo City", "202-555-0110"),
    sample("office", "عنوان المكتب", "Office address", "20 شارع التجربة، حي النموذج، مدينة العرض", "20 Sample Street, Sample District, Demo City", "202-555-0111"),
    sample("pickup", "عنوان الاستلام", "Pickup address", "30 شارع العرض، حي النموذج، مدينة العرض", "30 Demo Street, Sample District, Demo City", "202-555-0112"),
  ];
  const addresses = () => demo.read().addresses || SAMPLES;
  const defaultId = () => (addresses().some((a) => a.id === demo.read().defaultAddress) ? demo.read().defaultAddress : addresses()[0]?.id);
  const shipTo = () => addresses().find((a) => a.id === demo.read().shipTo) || addresses().find((a) => a.id === defaultId());

  /* ---------- Basket W036-W038 ---------- */
  let designed;
  const basketPage = () => {
    /* global sellers, render */
    if (typeof sellers === "undefined") return;
    designed ??= JSON.stringify(sellers);
    const live = priced();
    sellers.length = 0;
    if (live) {
      const products = bag().map((item) => ({ kind: "laptop", current: (cents(item.price) * item.qty) / 100, previous: (cents(item.price) * item.qty) / 100, name: [nameOf(item), nameOf(item)], options: [] }));
      sellers.push({ name: ["سوقك", "Souqak"], selected: true, products });
    } else sellers.push(...JSON.parse(designed));
    render();
    $$(".selection").forEach((mark) => {
      control(mark, "checkbox", t("تحديد", "Select"));
      mark.setAttribute("aria-checked", String(mark.classList.contains("checked")));
    });
    $$(".product").forEach((line, index) => {
      const item = live ? bag()[index] : null;
      const remove = make("button", t("إزالة", "Remove"), line.querySelector(".details"), "demo-remove");
      remove.type = "button";
      remove.style.justifySelf = "start";
      if (!item) return;
      line.dataset.id = item.id;
      const mark = line.querySelector(".selection");
      mark.classList.toggle("checked", !item.off);
      mark.textContent = item.off ? "" : "✓";
      mark.setAttribute("aria-checked", String(!item.off));
      set(line.querySelector(".prices strong"), money(cents(item.price) * item.qty));
      line.querySelector(".prices s")?.remove();
      const count = line.querySelector(".quantity");
      count.textContent = "";
      for (const [className, sign, name] of [["demo-less", "−", t("تقليل الكمية", "Decrease quantity")], ["", "", ""], ["demo-more", "+", t("زيادة الكمية", "Increase quantity")]]) {
        if (!className) {
          make("bdi", String(item.qty), count).style.marginInline = "12px";
          continue;
        }
        const button = make("button", sign, count, className);
        button.type = "button";
        button.setAttribute("aria-label", name);
        Object.assign(button.style, { minHeight: "44px", minWidth: "44px" });
      }
    });
    if (!live) return;
    const sum = totals(chosen());
    set($("#basket-title"), t(`السلة (${itemsWord(sum.count)} محددة)`, `Basket (${itemsWord(sum.count)} selected)`));
    const rows = $$(".totals dl > div");
    set(rows[0].querySelector("dt"), t(`المجموع الفرعي (${itemsWord(sum.count)})`, `Subtotal (${itemsWord(sum.count)})`));
    set(rows[0].querySelector("dd"), money(sum.subtotal));
    set(rows[1].querySelector("dd"), money(-sum.discount));
    set(rows[2].querySelector("dd"), freeOr(sum.fee));
    set(rows[4].querySelector("dd"), money(sum.total));
  };
  const redraw = (selector, element) => {
    const index = $$(selector).indexOf(element);
    basketPage();
    $$(selector)[index]?.focus();
  };
  const toggle = (mark) => {
    if (mark.closest(".gift")) {
      const on = mark.classList.toggle("checked");
      mark.textContent = on ? "✓" : "";
      mark.setAttribute("aria-checked", String(on));
      return false;
    }
    const line = mark.closest(".product");
    if (priced()) {
      const item = line && bag().find((entry) => entry.id === line.dataset.id);
      if (item) change(item.id, { off: !item.off });
      else {
        const off = bag().every((entry) => !entry.off);
        demo.save({ basket: bag().map((entry) => ({ ...entry, off })) });
      }
    } else {
      const seller = sellers[$$(".seller").indexOf(mark.closest(".seller"))];
      const stored = JSON.parse(designed);
      stored[sellers.indexOf(seller)].selected = !seller.selected;
      designed = JSON.stringify(stored);
    }
    redraw(".selection", mark);
    return false;
  };
  const quantityInBasket = (button) => {
    step(button.closest(".product").dataset.id, button.classList.contains("demo-more"));
    redraw(`.${button.classList[0]}`, button);
    return false;
  };
  const askRemove = (button) => demo.save({ removing: button.closest(".product").dataset.id || null });
  const emptyNote = (button) => {
    const box = panel(button, t("لا يمكن المتابعة", "Nothing to check out"));
    box.text(t("لا توجد منتجات محددة في السلة.", "There are no selected products in the basket."));
    box.button(t("استكشف المنتجات", "Explore products"), () => box.close(() => demo.go("W001")), true);
  };
  const toCheckout = (button) => {
    if (priced() && !chosen().length) {
      emptyNote(button);
      return false;
    }
    return true;
  };
  const emptyBasket = () => demo.save({ basket: [] });

  /* W038: the remove question over the basket. */
  const summary38 = (lines) => {
    const sum = lines.reduce((all, line) => ({ count: all.count + line.qty, now: all.now + line.now * line.qty, was: all.was + line.was * line.qty }), { count: 0, now: 0, was: 0 });
    const rows = $$(".summary dl > .row");
    set(rows[0].querySelector("dt span"), t(`المجموع الفرعي (${itemsWord(sum.count)})`, `Subtotal (${itemsWord(sum.count)})`));
    set(rows[0].querySelector("bdi"), money(sum.was));
    set(rows[1].querySelector("bdi"), money(sum.now - sum.was));
    set(rows[2].querySelector("bdi"), t("مجاني", "Free"));
    set(rows[4].querySelector("bdi"), money(sum.now));
    set($("#bag-title"), t(`عرباتك (${itemsWord(sum.count)})`, `Your basket (${itemsWord(sum.count)})`));
  };
  const drawn38 = () =>
    $$(".store li.product")
      .filter((line) => !line.hidden && line.style.display !== "none" && line.querySelector("input[type=checkbox]").checked)
      .map((line) => ({ qty: Number(line.querySelector(".qty").lastChild.textContent) || 1, now: cents(line.querySelector(".prices strong").textContent), was: cents(line.querySelector(".prices s").textContent) || cents(line.querySelector(".prices strong").textContent) }));
  const basket38 = () => {
    for (const input of $$(".store input[type=checkbox], .gift input")) {
      input.disabled = false;
      input.removeAttribute("aria-describedby");
    }
    gone("[id^=why-]");
    set($("#preview-note"), t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));
    $(".stores").addEventListener("change", (event) => {
      const store = event.target.closest(".store-head");
      if (store) $$("li input[type=checkbox]", store.closest(".store")).forEach((input) => (input.checked = event.target.checked));
      if (priced()) {
        const line = event.target.closest("li.product");
        for (const row of line ? [line] : $$(".store li.product[data-id]")) change(row.dataset.id, { off: !row.querySelector("input").checked });
      }
      summary38(drawn38());
      gone("#stale");
    });
    if (!priced()) return;
    const items = bag();
    const removing = items.find((item) => item.id === demo.read().removing) || items[0];
    const first = $("#line");
    const other = first.nextElementSibling.cloneNode(true);
    const stores = $$(".stores .store");
    stores.slice(1).forEach((store) => store.remove());
    set(stores[0].querySelector("h2"), t("سوقك", "Souqak"));
    const fill38 = (line, item) => {
      line.dataset.id = item.id;
      set(line.querySelector("h3"), nameOf(item));
      set(line.querySelector(".prices strong"), money(cents(item.price)));
      set(line.querySelector(".prices s"), "");
      gone(`[data-id="${CSS.escape(item.id)}"] .options, [data-id="${CSS.escape(item.id)}"] .action-note`);
      line.querySelector(".qty").lastChild.textContent = ` ${item.qty}`;
      line.querySelector("input").checked = !item.off;
    };
    const list = first.parentElement;
    list.replaceChildren(first);
    fill38(first, removing);
    for (const item of items.filter((entry) => entry !== removing)) {
      const line = other.cloneNode(true);
      line.querySelector("h3").removeAttribute("id");
      line.querySelector("input").removeAttribute("aria-labelledby");
      list.append(line);
      fill38(line, item);
    }
    $$("#remove [data-copy=t5], #remove [data-copy=t6]").forEach((element) => set(element, nameOf(removing)));
    set($("#remove [data-copy=t7]"), money(cents(removing.price)));
    summary38(drawn38());
  };
  const removeAsked = () => {
    if (!priced()) {
      const items = bag();
      if (items.length) demo.save({ basket: items.slice(1) });
      badge();
      return true;
    }
    drop($("#line").dataset.id);
    $("#remove").close();
    demo.go(bag().length ? "W036" : "W037");
    return false;
  };
  const quantity38 = (button) => {
    const line = button.closest("li");
    const count = line.querySelector(".qty").lastChild;
    const now = Number(count.textContent) || 1;
    const up = button.dataset.label === "more";
    if (button.id === "ask" && now === 1) {
      $("#remove").showModal();
      return false;
    }
    count.textContent = ` ${Math.max(1, Math.min(99, now + (up ? 1 : -1)))}`;
    if (priced()) step(line.dataset.id, up);
    summary38(drawn38());
    gone("#stale");
    badge();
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
  const shut = () => $("#remove")?.close();

  /* W037: the empty basket. */
  const chooseShipTo = (button) => {
    const box = panel(button, t("الشحن إلى", "Ship to"));
    const radios = box.radios(t("عناوين تجريبية", "Sample addresses"), addresses().map((a) => [a.id, `${word(a.name)}، ${word(a.line)}`]), shipTo()?.id);
    box.button(t("تطبيق", "Apply"), () => {
      const picked = radios.find((radio) => radio.checked);
      if (picked) demo.save({ shipTo: picked.value });
      set($(".shipping p"), word(shipTo()?.name));
      box.close();
    }, true);
  };

  const basket = [
    { from: "W036", on: "button.clear", run: emptyBasket, to: "W037" },
    { from: "W036", on: "button.checkout", run: toCheckout, to: "W039" },
    { from: "W036", on: ".selection", run: toggle, see: ".selection" },
    { from: "W036", on: "button.demo-less, button.demo-more", run: quantityInBasket, see: ".quantity", when: () => priced() },
    { from: "W036", on: "button.demo-remove", run: askRemove, to: "W038" },
    { from: "W037", on: "button.explore", to: "W001" },
    opens("W037", ".shipping button", chooseShipTo),
    opens("W037", "button.checkout", emptyNote),
    { from: "W037", on: ".gift input", native: true },
    { from: "W038", on: "#confirm", run: removeAsked, after: false, to: null, setup: [() => $("#remove").open || $("#ask").click()], when: () => priced() },
    { from: "W038", on: "#confirm", run: removeAsked, after: true },
    { from: "W038", on: "#keep, #close", back: true, to: "W036" },
    { from: "W038", on: "button.clear", run: emptyBasket, to: "W037", setup: [shut] },
    { from: "W038", on: "button.confirm", run: toCheckout, to: "W039", setup: [shut] },
    { from: "W038", on: "button.change", to: "W039", setup: [shut] },
    { from: "W038", on: "button.step", run: quantity38, setup: [shut] },
    opens("W038", "button.option", picker, { setup: [shut] }),
  ];

  /* ---------- Checkout W039-W044 ---------- */
  const shipping = ["W039", "W040"];
  /* The address dialog belongs to the same page: tell the demo which of the two frames is showing. */
  const dialogFrame = () => (demo.frame = $("#address-dialog").open ? "W040" : "W039");
  let rowTemplate;
  const addressRows = () => {
    const list = $("section.addresses div.addresses");
    rowTemplate ??= list.firstElementChild.cloneNode(true);
    list.replaceChildren();
    for (const address of addresses()) {
      const row = rowTemplate.cloneNode(true);
      row.dataset.id = address.id;
      const radio = row.querySelector("input");
      radio.value = address.id;
      radio.checked = address.id === shipTo()?.id;
      const text = radio.nextElementSibling;
      text.replaceChildren();
      const head = make("strong", "", text);
      if (address.id === defaultId()) {
        make("span", t("افتراضي", "Default"), head, "tag");
        head.append(" ");
      }
      make("span", word(address.name), head);
      make("span", word(address.line), text);
      if (address.phone) make("small", address.phone, text);
      const edit = row.querySelector("button");
      edit.disabled = false;
      edit.setAttribute("aria-label", t(`تعديل: ${word(address.name)}`, `Edit: ${word(address.name)}`));
      edit.textContent = t("تعديل", "Edit");
      list.append(row);
    }
  };
  const paintShipping = () => {
    const state = demo.read();
    const pickup = state.shipping === "pickup";
    const rows = $$(".summary dl > div");
    if (priced()) {
      const sum = totals(chosen());
      set(rows[0].querySelector("dt"), t(`المجموع الفرعي (${itemsWord(sum.count)})`, `Subtotal (${itemsWord(sum.count)})`));
      set(rows[0].querySelector("bdi"), money(sum.subtotal));
      set(rows[1].querySelector("bdi"), money(-sum.discount));
      set($("#fee"), money(sum.fee));
      set($("#total"), money(sum.total));
    } else if (pickup) {
      set($("#fee"), money(0));
      set($("#total"), money(184425 - 9527));
    }
  };
  const resetDialog = () => {
    demo.save({ editing: null });
    for (const id of ["first", "last", "full", "building-number", "postal", "phone"]) $(`#${id}`).value = "";
    $("#address-dialog [role=switch]").checked = false;
    set($("#address-title"), t("إضافة عنوان شحن جديد", "Add a new shipping address"));
  };
  const prefill = () => {
    const address = addresses().find((a) => a.id === demo.read().editing);
    if (!address) return;
    const [first, ...rest] = word(address.name).split(" ");
    $("#first").value = first;
    $("#last").value = rest.join(" ");
    $("#full").value = word(address.line);
    $("#address-dialog [role=switch]").checked = address.id === defaultId();
    set($("#address-title"), t("تعديل عنوان الشحن", "Edit the shipping address"));
  };
  const editHere = (button) => {
    demo.save({ editing: button.closest(".address-row").dataset.id });
    $("#add").click();
    prefill();
    return false;
  };
  const saveAddress = (button) => {
    if (!filled(button.closest(".actions"), ["first", "last", "full"])) return false;
    const editing = demo.read().editing;
    const id = editing || `a${Date.now().toString(36)}`;
    const values = { id, name: `${$("#first").value} ${$("#last").value}`.trim(), line: $("#full").value.trim() };
    const list = addresses().map((a) => (a.id === id ? { ...a, ...values } : a));
    if (!editing) list.push(values);
    demo.save({ addresses: list, shipTo: id, ...($("#address-dialog [role=switch]").checked ? { defaultAddress: id } : {}) });
    $("#demo-b-note")?.remove();
    if (demo.read().from === "W050") {
      demo.save({ editing: null });
      demo.go("W050");
    } else {
      addressRows();
      history.back();
    }
    return false;
  };
  const STORES = () => [t("فرع سوقك التجريبي، حي المثال", "Souqak sample branch, Example District"), t("نقطة استلام تجريبية، حي العينة", "Sample pickup point, Sample District")];
  const pickupView = (on) => {
    const section = $("section.shipping");
    const method = section.querySelector(":scope > fieldset");
    const list = $("section.addresses");
    let stores = $("#demo-stores");
    if (!stores) {
      stores = make("fieldset", "", section);
      stores.id = "demo-stores";
      make("legend", t("اختر متجر الاستلام (تجريبي)", "Choose a pickup store (sample)"), stores);
      STORES().forEach((name, index) => {
        const label = make("label", "", stores, "address");
        const radio = make("input", "", label);
        radio.type = "radio";
        radio.name = "store";
        radio.value = name;
        radio.checked = demo.read().pickup ? demo.read().pickup === name : index === 0;
        radio.addEventListener("change", () => demo.save({ pickup: name }));
        make("strong", name, make("span", "", label));
      });
    }
    stores.style.display = on ? "" : "none";
    method.style.display = list.style.display = on ? "none" : "";
    const [shipped, picked] = [$(".segments strong"), $(".segments button")];
    for (const [element, active] of [[shipped, !on], [picked, on]]) {
      element.setAttribute("aria-pressed", String(active));
      element.style.background = active ? "white" : "transparent";
      element.style.color = active ? "inherit" : "var(--muted)";
    }
  };
  const pickup = (on) => () => {
    demo.save({ shipping: on ? "pickup" : $("input[name=method]:checked").value, pickup: demo.read().pickup || STORES()[0] });
    pickupView(on);
    if (!on) $("input[name=method]:checked").dispatchEvent(new Event("change", { bubbles: true }));
    paintShipping();
    return false;
  };
  let shippingReady = false;
  function shippingPage() {
    if (shippingReady) return;
    shippingReady = true;
    set($(".summary button.primary"), t("المتابعة إلى الدفع", "Continue to payment"));
    set($("#draft-note"), t("استخدم بيانات تجريبية. يبقى العنوان في هذا العرض حتى تغلق علامة التبويب.", "Use sample details. The address stays in this demo until you close the tab."));
    set($(".segments button"), t("الاستلام من المتجر", "Store pickup"));
    control($(".segments strong"));
    $("#adapted").hidden = true;
    addressRows();
    $("section.addresses div.addresses").addEventListener("change", (event) => demo.save({ shipTo: event.target.value }));
    for (const radio of $$("input[name=method]")) {
      radio.addEventListener("change", () => {
        demo.save({ shipping: radio.value });
        paintShipping();
      });
    }
    const state = demo.read();
    const saved = $(`input[name=method][value="${state.shipping}"]`);
    if (saved) {
      saved.checked = true;
      saved.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (state.shipping === "pickup") pickupView(true);
    paintShipping();
    if (demo.frame === "W040") prefill();
    addEventListener("popstate", () => {
      if (history.state?.demoPanel) return;
      if (!$("#address-dialog").open) {
        if (demo.read().from === "W050") {
          demo.save({ editing: null });
          return demo.go("W050");
        }
        resetDialog();
      }
      dialogFrame();
    });
  }

  /* W041, W042: payment. */
  const paintPayment = () => {
    if (!priced()) return;
    const sum = totals(chosen());
    const rows = $$(".summary-shell dl > div");
    set(rows[0].querySelector("dt"), t(`المجموع الفرعي (${itemsWord(sum.count)})`, `Subtotal (${itemsWord(sum.count)})`));
    set(rows[0].querySelector("dd"), money(sum.subtotal));
    set(rows[1].querySelector("dd"), money(-sum.discount));
    set(rows[2].querySelector("dd"), freeOr(sum.fee));
    set(rows[4].querySelector("dd"), money(sum.total));
  };
  const promo = (on) => () => {
    demo.save({ promo: on });
    $("#applied").setAttribute("aria-pressed", String(on));
    $("#standard").setAttribute("aria-pressed", String(!on));
    $("#promo-empty").hidden = on;
    $("#promo-filled").hidden = !on;
    $("#promo-success").hidden = !on;
    paintPayment();
    demo.frame = on ? "W042" : "W041";
    return false;
  };
  const choose = (picked, all) => {
    for (const item of all) {
      item.classList.toggle("selected", item === picked);
      if (item === picked) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
  };
  const chooseCard = (button) => {
    const cards = button.closest("ul");
    choose(button.closest("li"), $$("li", cards));
    $$("li", cards).forEach((card) => $$("button", card)[1].setAttribute("aria-pressed", String(card.contains(button))));
    return false;
  };
  const editSavedCard = (button) => {
    const title = button.closest("li").querySelector(".record-copy");
    const box = panel(button, t("تعديل بطاقة تجريبية", "Edit a sample card"));
    const name = box.field(t("اسم البطاقة", "Card label"), { value: title.textContent.trim() });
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
      const list = $("ul.records.addresses");
      const item = list.lastElementChild.cloneNode(true);
      set(item.lastElementChild, line.value.trim());
      list.append(item);
      control(item);
      choose(item, $$("li", list));
      box.close();
    }, true);
  };
  const paymentPage = () => {
    gone("#saved-reason, #address-reason");
    set($(".card-entry .note"), t("لا تُدخل أي أرقام بطاقات في هذا العرض.", "No card numbers are entered in this demo."));
    $$("ul.records.addresses li, li.method").forEach((item) => control(item));
    paintPayment();
  };
  const pay = (button) => {
    if (priced() && !chosen().length) {
      emptyNote(button);
      return false;
    }
    let order = null;
    if (priced()) {
      const orders = demo.read().orders || [];
      order = { id: `DEMO-${201 + orders.length}`, items: chosen(), shipping: demo.read().shipping || "standard", address: shipTo(), pickup: demo.read().pickup, ...totals(chosen()) };
      demo.save({ orders: [order, ...orders], basket: bag().filter((item) => item.off) });
    } else demo.save({ basket: [] });
    demo.save({ paid: true, paying: true, promo: false, lastOrder: order?.id ?? null });
    return true;
  };
  const lastOrder = () => (demo.read().orders || []).find((order) => order.id === demo.read().lastOrder);
  const processing = () => {
    const order = lastOrder();
    if (!order) return;
    const values = $$("#processing dl bdi");
    set(values[0], money(order.subtotal - order.discount));
    set(values[1], money(order.fee));
    set(values[2], money(order.total));
  };
  const receipt = () => {
    const order = lastOrder();
    gone(".footer p");
    /* Room to scroll, so that the Demo guide button does not sit on "Back to home". */
    $(".footer").style.paddingBlockEnd = "72px";
    if (!order) return;
    const product = $("#receipt .product");
    set(product.querySelector("p bdi"), order.id);
    set(product.querySelector("h2"), order.items.map(nameOf).join("، "));
    set(product.querySelector("p:last-child bdi"), money(order.total));
    const list = $("#receipt .item dl");
    set(list.children[1].querySelector("dd"), order.shipping === "pickup" ? order.pickup : `${word(order.address?.name)}، ${word(order.address?.line)}`);
    const row = (label, value) => {
      const line = list.children[0].cloneNode(true);
      set(line.querySelector("dt"), label);
      set(line.querySelector("dd"), value);
      list.append(line);
    };
    order.items.forEach((item) => row(`${nameOf(item)} × ${item.qty}`, money(cents(item.price) * item.qty)));
    row(t("المجموع الفرعي", "Subtotal"), money(order.subtotal));
    if (order.discount) row(t("الخصم", "Discount"), money(-order.discount));
    row(t("الشحن", "Shipping"), freeOr(order.fee));
    row(t("الإجمالي", "Total"), money(order.total));
  };
  const checkout = [
    { from: "W039", on: "#add", after: true, run: () => (dialogFrame(), false), to: "W040", see: "#address-dialog[open]" },
    { from: "W039", on: ".address-row button", run: editHere, see: "#address-dialog[open]" },
    { from: "W040", on: "#address-dialog button.primary", run: saveAddress, to: "W039", see: "body:not(:has(#address-dialog[open]))", setup: [fill({ first: "Sample", last: "Shopper", full: "Sample street" })] },
    { from: "W040", on: "#address-dialog [data-dismiss]", to: "W039", native: true, see: "body:not(:has(#address-dialog[open]))" },
    { from: "W039", on: ".segments button", run: pickup(true), see: "#demo-stores" },
    { from: "W039", on: ".segments strong", run: pickup(false), see: "section.addresses", setup: [() => $(".segments button").click()] },
    { from: "W039", on: ".summary button.primary", to: "W041" },
    { from: "W041", on: 'button[data-en="Apply code"]', run: promo(true), to: "W042", see: "#promo-success" },
    { from: "W041", on: "#applied", run: promo(true), to: "W042", see: "#promo-success" },
    { from: "W042", on: "#standard", run: promo(false), to: "W041", see: "#promo-empty" },
    { from: ["W041", "W042"], on: ".order-action button", run: pay, to: "W043" },
    { from: ["W041", "W042"], on: 'button[data-en="Choose"]', run: chooseCard, see: "li.selected button[aria-pressed=true]" },
    opens(["W041", "W042"], 'button[data-en="Edit"]', editSavedCard),
    opens(["W041", "W042"], 'button[data-en="Add address"]', addBilling),
    { from: ["W041", "W042"], on: "ul.records.addresses li", run: (item) => (choose(item, $$("li", item.parentElement)), false), see: "ul.records.addresses li.selected" },
    { from: ["W041", "W042"], on: "li.method", run: (item) => (choose(item, $$("li.method")), false), see: "li.method.selected" },
    { from: "W043", on: "#show-receipt", to: "W044" },
    { from: "W044", on: "#show-processing", to: "W043" },
    { from: "W044", on: '.footer button[data-en="Back to home"]', to: "W001" },
    { from: "W044", on: '.footer button[data-en="Track order"]', run: () => demo.save({ openOrder: lastOrder() ? { number: lastOrder().id, state: "pending" } : null }), to: "W047" },
  ];

  /* ---------- Account side menu and headers, W045-W051 ---------- */
  const account45 = ["W045", "W046", "W047", "W048"];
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
    { from: ["W049", "W051"], not: to, on: `.acc-side .acc-item[data-item="${item}"]`, to },
    { from: "W050", not: to, on: "#sidebar li", text, to },
  ]);
  const signOut = [/Sign out/, /تسجيل الخروج/];
  const cartFrame = () => (bag().length ? "W036" : "W008");
  side.push(
    { from: account45, on: ".sidebar button", text: signOut, to: "W004" },
    { from: ["W049", "W051"], on: ".acc-side .acc-logout", to: "W004" },
    { from: "W050", on: ".side-item.logout", to: "W004" },
    /* These account pages carry their own plain header, not the shop's. */
    { from: account45, on: ".storefront .search button", to: "W003", widths: [700, 9999] },
    { from: account45, on: ".storefront input[type=search]", to: "W005" },
    { from: account45, on: ".storefront .wordmark", to: "W001" },
    { from: account45, on: ".breadcrumbs span:first-child", to: "W001" },
    { from: ["W049", "W051"], on: ".acc-crumbs span:first-child", to: "W001" },
    /* W049 carries the shop's header; it behaves as on the shop's own pages. */
    { from: "W049", on: ".store-header .logo", to: "W001" },
    { from: "W049", on: ".store-header #language", to: "W010" },
    { from: "W049", on: ".store-header .category", to: "W003" },
    { from: "W049", on: ".store-header .search-field", to: () => (demo.read().searched ? "W007" : "W005") },
    { from: "W049", on: '.store-header [data-label="cart"]', to: cartFrame },
    { from: "W049", on: ".store-header #bell-button", to: "W009" },
    { from: "W049", on: ".store-header #profile-button", to: () => (demo.read().signedIn === false ? "W011" : "W002") },
    { from: "W050", on: "#brand, #home", to: "W001" },
    { from: "W050", on: "#categories", to: "W003", widths: [700, 9999] },
    { from: "W050", on: "#search", to: "W005", widths: [700, 9999] },
    { from: "W050", on: ".store-icons span:nth-child(1)", to: "W002" },
    { from: "W050", on: ".store-icons span:nth-child(2)", to: "W009" },
    { from: "W050", on: ".store-icons span:nth-child(3)", to: cartFrame },
  );

  /* ---------- Profile, W045 ---------- */
  const resetProfile = () => {
    $$(".fields input").forEach((input) => (input.value = input.defaultValue));
    $$(".fields select").forEach((select) => (select.selectedIndex = 0));
    set($("#edit-status"), t("أُعيدت البيانات التجريبية.", "The sample details are back."));
    return false;
  };
  const saveProfile = () => {
    const name = $(".fields input");
    const missing = !name.value.trim();
    name.setAttribute("aria-invalid", String(missing));
    if (missing) name.focus();
    set($("#edit-status"), missing ? t("الاسم الكامل مطلوب.", "The full name is needed.") : t("حُفظ التعديل في هذا العرض فقط.", "Saved in this demo only."));
    return false;
  };
  const AVATARS = [["SC", "#dfccec", "الأحرف الأولى", "Initials"], ["●", "#d5e3f7", "دائرة", "Circle"], ["■", "#d8ead9", "مربع", "Square"], ["▲", "#f3e2c7", "مثلث", "Triangle"]];
  const paintAvatar = () => {
    const [mark, colour] = AVATARS[demo.read().avatar || 0];
    const avatar = $(".avatar");
    avatar.textContent = mark;
    avatar.style.background = colour;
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
    const status = article.querySelector(".status");
    status.className = "status cancelled";
    status.textContent = t("ملغى", "Cancelled");
    $$(".actions button", article).find((button) => /Cancel order|إلغاء الطلب/.test(button.textContent))?.remove();
  };
  const ordersPage = () => {
    gone("#navigation-status");
    set($("#preview-scope"), t("طلبات تجريبية. لا يُرسل أي شيء.", "Sample orders. Nothing is sent."));
    const list = $(".orders");
    const template = list.firstElementChild.cloneNode(true);
    for (const order of [...(demo.read().orders || [])].reverse()) {
      const row = template.cloneNode(true);
      row.querySelector("article").setAttribute("aria-labelledby", order.id);
      const heading = row.querySelector("h2");
      heading.id = order.id;
      set(heading.querySelector("bdi"), `#${order.id}`);
      set(row.querySelector(".merchant"), t("سوقك", "Souqak"));
      set(row.querySelector(".product"), order.items.map((item) => `${nameOf(item)} × ${item.qty}`).join("، "));
      set(row.querySelector(".total dd bdi"), money(order.total));
      set(row.querySelector(".order-footer p"), order.shipping === "pickup" ? order.pickup : `${t("الشحن إلى", "Shipping to")} · ${word(order.address?.name)}`);
      list.prepend(row);
    }
    $$(".orders article").filter((article) => cancelled().includes(article.getAttribute("aria-labelledby"))).forEach(markCancelled);
    set($(".sidebar .count"), String(list.children.length));
    $$(".orders .actions button").filter((button) => (demo.read().reviews || {})[button.closest("article").getAttribute("aria-labelledby")] && /review|تقييم/i.test(button.textContent)).forEach((button) => (button.textContent = t("عرض التقييم", "Your review")));
  };
  const openOrder = (button) => {
    const article = button.closest("article");
    const status = article.querySelector(".status");
    demo.save({ openOrder: { number: article.getAttribute("aria-labelledby"), state: STAGES.find((name) => status.classList.contains(name)) || "cancelled", product: article.querySelector(".product").textContent, merchant: article.querySelector(".merchant").textContent, total: article.querySelector(".total dd").textContent.trim() } });
  };
  const cancelInList = (button) => {
    const article = button.closest("article");
    demo.save({ cancelled: [...cancelled(), article.getAttribute("aria-labelledby")] });
    markCancelled(article);
    return false;
  };
  const filterOrders = (link) => {
    const wanted = link.getAttribute("href").match(/-([a-z]+)\.html/)[1];
    $$(".filters a").forEach((other) => (other === link ? other.setAttribute("aria-current", "page") : other.removeAttribute("aria-current")));
    let shown = 0;
    for (const row of $$(".orders > li")) {
      row.hidden = wanted !== "all" && !row.querySelector(`.status.${wanted}`);
      if (!row.hidden) shown += 1;
    }
    let none = $(".order-list .empty");
    if (!none) {
      none = make("p", "", null, "empty");
      $(".orders").after(none);
    }
    none.textContent = shown ? "" : t("لا توجد طلبات بهذه الحالة.", "No orders with this status.");
    none.hidden = !!shown;
    return false;
  };
  const showCancelled = () => {
    set($(".metadata dd"), t("ملغى", "Cancelled"));
    $(".metadata dd").dataset.cancelled = "1";
    $(".progress")?.remove();
    set($(".cancel-note"), t("أُلغي هذا الطلب التجريبي.", "This sample order was cancelled."));
    $$(".stacked button").find((button) => /Cancel order|إلغاء الطلب/.test(button.textContent))?.remove();
  };
  const orderPage = () => {
    set($("#scope"), t("طلب تجريبي. لا يُرسل أي شيء.", "Sample order. Nothing is sent."));
    const open = demo.read().openOrder;
    if (!open) {
      if (demo.frame === "W047" && cancelled().includes("DEMO-D01")) showCancelled();
      return;
    }
    const order = (demo.read().orders || []).find((entry) => entry.id === open.number);
    const items = order
      ? order.items.map((item) => ({ name: nameOf(item), qty: item.qty, amount: money(cents(item.price) * item.qty) }))
      : [{ name: open.product, qty: 1, amount: open.total }];
    const list = $(".items");
    const template = list.firstElementChild.cloneNode(true);
    list.replaceChildren();
    for (const item of items) {
      const line = template.cloneNode(true);
      set(line.querySelector("strong"), item.name);
      line.querySelector("p.muted")?.remove();
      const detail = line.querySelector("p");
      detail.textContent = `${t("الكمية", "Quantity")} ${item.qty} · `;
      make("bdi", item.amount, detail);
      list.append(line);
    }
    const count = items.reduce((sum, item) => sum + item.qty, 0);
    set($("#items-heading"), t(`عناصر الطلب (${count})`, `Order items (${count})`));
    set($("#items-heading + .merchant"), order ? t("سوقك", "Souqak") : open.merchant);
    const rows = $("#summary-heading + dl");
    rows.replaceChildren();
    const row = (label, value, className) => {
      const line = make("div", "", rows, className);
      make("dt", label, line);
      make("bdi", value, make("dd", "", line));
    };
    row(t(`المجموع الفرعي (${count})`, `Subtotal (${count})`), order ? money(order.subtotal) : open.total);
    if (order?.discount) row(t("الخصم", "Discount"), money(-order.discount));
    row(t("الشحن", "Shipping"), freeOr(order?.fee || 0));
    row(t("الإجمالي", "Total"), order ? money(order.total) : open.total, "total");
    set($("#about-heading + .identity bdi"), `#${open.number}`);
    if (order) {
      set($("#address-heading + .identity strong"), order.shipping === "pickup" ? t("استلام من المتجر", "Store pickup") : word(order.address?.name));
      set($("#address-heading + .identity p"), order.shipping === "pickup" ? order.pickup : word(order.address?.line));
    }
    const stage = Math.max(0, STAGES.indexOf(open.state));
    $$(".progress li").forEach((li, index) => (index === stage ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current")));
    set($(".metadata dd"), $$(".progress li")[stage]?.textContent ?? "");
    if (demo.frame === "W047") {
      if (open.state === "cancelled" || cancelled().includes(open.number)) showCancelled();
      else if (open.state !== "pending") {
        $$(".stacked button").find((button) => /Cancel order|إلغاء الطلب/.test(button.textContent))?.remove();
        gone(".cancel-note");
      }
    }
  };
  const cancelOrder = () => {
    demo.save({ cancelled: [...cancelled(), demo.read().openOrder?.number || "DEMO-D01"] });
    showCancelled();
    return false;
  };
  const received = (button) => {
    set($("#shipment-heading"), t("أكدت استلام الطلب.", "You confirmed receipt."));
    set($("#shipment-heading + p"), t("طلب تجريبي: لم يُرسل شيء.", "Sample order: nothing was sent."));
    button.closest(".actions").remove();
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
      box.button(t("اعتبره مرتبطًا (تجريبي)", "Mark as linked (sample)"), () => box.close(() => linked(item, true)), true);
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
  const addressCards = () => {
    $$("#cards article").forEach((card) => card.remove());
    for (const address of addresses()) {
      const card = $("#card-template").content.firstElementChild.cloneNode(true);
      card.dataset.id = address.id;
      set(card.querySelector("h3"), word(address.name));
      set(card.querySelector(".street"), word(address.line));
      if (address.phone) set(card.querySelector(".phone"), address.phone);
      else card.querySelector(".phone").closest("p").remove();
      const badgeMark = card.querySelector(".default");
      const makeDefault = card.querySelector(".make-default");
      if (address.id === defaultId()) {
        badgeMark.textContent = t("افتراضي", "Default");
        makeDefault.remove();
      } else {
        badgeMark.remove();
        makeDefault.textContent = t("تعيين كافتراضي", "Set as default");
      }
      set(card.querySelector(".edit span:last-child"), t("تعديل", "Edit"));
      card.querySelector(".delete").setAttribute("aria-label", t(`حذف العنوان: ${word(address.name)}`, `Delete address: ${word(address.name)}`));
      $$("button", card).forEach((button) => {
        button.disabled = false;
        button.removeAttribute("aria-describedby");
      });
      $("#cards").insertBefore(card, $("#cards").lastElementChild);
    }
    set($("#address-title"), t(`عنوانك (${addresses().length})`, `Your addresses (${addresses().length})`));
  };
  const deleteAddress = (button) => {
    const id = button.closest("article").dataset.id;
    demo.save({ addresses: addresses().filter((a) => a.id !== id) });
    addressCards();
    $("#cards .add").focus();
    return false;
  };
  const makeDefault = (button) => {
    const id = button.closest("article").dataset.id;
    demo.save({ defaultAddress: id, shipTo: id });
    addressCards();
    $(`#cards article[data-id="${CSS.escape(id)}"] .edit`).focus();
    return false;
  };
  const editThere = (button) => demo.save({ editing: button.closest("article").dataset.id });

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

  const profile = { from: "W045", on: ".account button" };
  const actions = "article .actions button";
  const pages = [
    { ...profile, text: ["Save changes", "حفظ التغييرات"], run: saveProfile, see: "#edit-status" },
    { ...profile, text: ["Reset all", "إعادة تعيين الكل"], run: resetProfile, see: "#edit-status" },
    { ...profile, text: ["Reset password", "إعادة تعيين كلمة المرور"], to: "W013" },
    opens("W045", ".account button", changePhoto, { text: ["Change photo", "تغيير الصورة"] }),
    { from: "W046", on: ".filters a", run: filterOrders, see: ".filters a[aria-current=page]" },
    { from: "W046", on: `article:has(.status.pending, .status.packing, .status.cancelled) .actions button`, text: ["View details", "عرض التفاصيل"], run: openOrder, to: "W047" },
    { from: "W046", on: `article:has(.status.shipped, .status.completed) .actions button`, text: ["View details", "عرض التفاصيل"], run: openOrder, to: "W048" },
    { from: "W046", on: actions, text: ["Cancel order", "إلغاء الطلب"], run: cancelInList, see: ".status.cancelled" },
    { from: "W046", on: actions, text: ["Contact support", "اتصل بالمسؤول"], to: "W051" },
    opens("W046", actions, review, { text: ["Leave a review", "أضف تقييمًا", "Your review", "عرض التقييم"] }),
    opens("W046", actions, driverChat, { text: ["Contact driver", "اتصل بالسائق"] }),
    { from: "W047", on: ".stacked button", text: ["Cancel order", "إلغاء الطلب"], run: cancelOrder, see: "[data-cancelled]" },
    opens(["W047", "W048"], ".stacked button", storeChat, { text: ["Chat with store", "الدردشة مع المتجر"] }),
    opens("W048", ".driver button", driverChat, { text: ["Chat with driver", "دردش مع السائق"] }),
    opens("W048", ".driver button", callDriver, { text: ["Call driver", "اتصل بالسائق"] }),
    { from: "W047", on: '.switch a[href*="-completed"]', to: "W048", native: true },
    { from: "W048", on: '.switch a[href*="-detail"]', to: "W047", native: true },
    { from: "W048", on: ".shipment button", run: received, see: "#shipment-heading" },
    { from: "W049", on: "li.pay-card button.remove", run: removeCard, see: "#saved-title" },
    opens("W049", "li.pay-card button.edit", (button) => cardForm(button, button.closest("li"))),
    opens("W049", "button.add-card", (button) => cardForm(button)),
    { from: "W049", on: "li.wallet button.disconnect", run: disconnect, see: "#others-title" },
    opens("W049", "li.wallet button.manage, li.wallet button.connect", wallet),
    { from: "W050", on: "button.delete", run: deleteAddress, see: "#address-title" },
    { from: "W050", on: "button.make-default", run: makeDefault, see: "#cards .default" },
    { from: "W050", on: "button.edit", run: editThere, to: "W040" },
    { from: "W050", on: "button.add", run: () => demo.save({ editing: null }), to: "W040" },
    opens("W051", "button.see", helpTopic),
    opens("W051", "section.mail button.reach", email),
    opens("W051", "section.call button.reach", call),
  ];

  const enter = {
    W015: () => demo.save({ signedIn: true }),
    W036: () => {
      followLanguage();
      basketPage();
    },
    W037: () => {
      followLanguage();
      const gift = $(".gift input");
      if (gift) {
        gift.disabled = false;
        gift.removeAttribute("aria-describedby");
      }
      set($(".shipping p"), word(shipTo()?.name));
      set($("#navigation-unavailable"), "");
      gone("#cart-unavailable");
    },
    W038: basket38,
    W039: () => shippingPage(),
    W040: () => shippingPage(),
    W041: paymentPage,
    W042: paymentPage,
    W043: () => {
      processing();
      if (!demo.read().paying) return;
      demo.save({ paying: false });
      /* replace, so that Back from the receipt returns to payment and not to the spinner. */
      setTimeout(() => {
        demo.save({ from: "W043" });
        location.replace(demo.address("W044"));
      }, 1500);
    },
    W044: receipt,
    W045: () => {
      gone("#navigation-status, #recovery-status");
      $$(".fields [disabled]:not(button)").forEach((field) => (field.disabled = false));
      /* This line also answers Save and Reset, so it must not be hidden as a "why unavailable" note. */
      $$('button[aria-describedby="edit-status"]').forEach((button) => button.removeAttribute("aria-describedby"));
      set($("#edit-status"), t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample details. Nothing is sent."));
      paintAvatar();
    },
    W046: ordersPage,
    W047: () => {
      gone("#navigation-status");
      orderPage();
    },
    W048: () => {
      gone("#navigation-status");
      orderPage();
    },
    W049: paymentMethods,
    W050: () => {
      set($("#notice"), t("عناوين شحن تجريبية. لا يُرسل أي شيء.", "Sample shipping addresses. Nothing is sent."));
      const icons = $(".store-icons");
      icons.removeAttribute("aria-hidden");
      [...icons.children].forEach((icon, index) => icon.setAttribute("aria-label", [t("قائمة الحساب", "Account menu"), t("الإشعارات", "Notifications"), t("السلة", "Cart")][index]));
      /* Else unlocking "Add" hides the notice as if it were its "why unavailable" note. */
      $("#cards .add").removeAttribute("aria-describedby");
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
      W040: [() => $("#address-dialog").open || $("#add").click()],
      W042: [() => $("#promo-filled").hidden && $("#applied").click()],
    },
    enter,
  });
})();
