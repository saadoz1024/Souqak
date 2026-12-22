/* Slice C: vendor daily work, and the header and side menu of every Vendor screen. Sample data only. */
(() => {
  "use strict";
  const rules = [];
  const open = {};
  const enter = {};
  const add = (from, on, to, more = {}) => rules.push({ from, on, to, ...more });

  /* A short plain message for something the person just did. */
  const say = (demo, ar, en) => {
    let box = document.getElementById("demo-note");
    if (!box) {
      box = document.createElement("p");
      box.id = "demo-note";
      box.setAttribute("role", "status");
      Object.assign(box.style, {
        position: "fixed", insetInline: "16px", bottom: "72px", margin: "0 auto", maxWidth: "420px", zIndex: "1100", pointerEvents: "none",
        padding: "12px 16px", borderRadius: "12px", background: "#1a144f", color: "#fff", textAlign: "center", font: "14px/1.5 system-ui",
      });
    }
    box.textContent = demo.t(ar, en);
    (document.querySelector("dialog:modal") || document.body).append(box);
  };

  /* V053 is one page for both languages, so its language goes in the address. */
  const address = (demo, frame, lang = demo.lang) => demo.address(frame, lang) + (frame === "V053" ? `&lang=${lang}` : "");
  const visit = (demo, frame) => {
    demo.save({ from: demo.frame });
    location.assign(address(demo, frame));
    return false;
  };

  /* ---------- Header and side menu, matched by what they say ---------- */

  const chrome =
    ":is(header,nav,aside,.side) :is(li:not(:has(a,button,li)),a,button):not([aria-expanded]), aside.sidebar p, .vf-logout";
  /* The words alone; icons, spaces and the menu's own "unavailable" line may surround them. */
  const words = (...names) =>
    new RegExp(`^[^\\p{L}\\p{N}]*(?:${names.join("|")})[^\\p{L}\\p{N}]*(?:(?:Unavailable in this preview|غير متاحة في هذه المعاينة)\\.?)?$`, "u");
  const counted = (...names) => new RegExp(`^(?:${names.join("|")})[^\\p{L}\\p{N}]*\\d+(?: \\d+)?$`, "u");
  const inPlace = function (demo) {
    return ![...document.querySelectorAll("dialog:modal")].some((open) => !open.closest("#souqak-demo-guide")) && demo.elements(this).length > 0;
  };
  /* On these two frames a drawer covers the header and menu until it is closed. */
  const covered = ["V054", "V062"];
  const menu = (text, to, more = {}) => add("*Vendor", chrome, to, { text, when: inPlace, not: covered, ...more });
  /* Phones may keep the menu behind a toggle. */
  const openMenu = [() => (document.getElementById("demo-menu") || document.querySelector(":is(nav,aside) button[aria-expanded=false]:not(.more)"))?.click()];
  /* A breadcrumb with the same words is already on the page; an opened menu would only cover it. */
  const side = (text, to, more) => {
    const crumb = (demo) => demo.elements({ on: chrome, text }).some((element) => element.closest("nav.crumbs"));
    return menu(text, to, { setup: [(demo) => { if (!crumb(demo)) openMenu[0](); }], ...more });
  };

  /* Some pages leave the top links out on a phone. */
  const visibleInPlace = function (demo) {
    return inPlace.call(this, demo) && demo.elements(this).some((element) => element.getClientRects().length > 0);
  };
  const top = (text, to) => menu(text, to, { when: visibleInPlace });
  top(words("Mall", "مول"), "W001");
  top(words("Discount codes", "اكواد خصم", "أكواد خصم"), "V016");
  menu(counted("Cart", "Basket", "السلة"), (el, demo) => (demo.read().basket?.length ? "W036" : "W008"));
  menu(counted("Notifications", "Alerts", "الإشعارات", "التنبيهات"), "W009");
  menu(words("Account", "الحساب"), "V017");
  top(words("All categories", "جميع الفئات"), "W003");

  side([words("Home", "الرئيسية", "الصفحة الرئيسية"), words("Back to dashboard", "العودة للوحة التحكم")], "V010");
  side([words("Orders", "الطلبات"), counted("[^\\p{L}]*Orders", "[^\\p{L}]*الطلبات")], "V011");
  side(words("Products", "المنتجات"), "V056");
  side(words("Suppliers", "الموردين", "الموردون"), "V030");
  side(words("Investment", "الاستثمار"), "V033");
  side(words("Factories", "المصانع"), "S014");
  side(words("Digital products", "المنتجات الرقمية"), "V021");
  side(words("Categories and attributes", "الفئات والسمات", "Category list", "Categories", "قائمة الفئات", "الفئات"), "V022");
  side(words("Attribute list", "Attributes", "قائمة السمات"), "V023");
  side(words("Brand list", "Brands", "قائمة العلامات التجارية"), "V024");
  side(words("Tag list", "Tags", "قائمة العلامات"), "V025");
  side(words("Customers", "العملاء"), "V013");
  side(words("Wallet", "Payments", "المحفظة", "المدفوعات"), "V018");
  side(words("Enquiries", "الاستعلام"), "V036");
  side(words("Buy from other stores", "From other stores", "Other stores", "شراء من متاجر اخرى", "شراء من متاجر أخرى", "مولد من متاجر أخرى"), "W001");
  side(words("Store settings", "Store details", "إعدادات المتجر", "بيانات المتجر"), "V048");
  side(words("Plans and payment", "Plans and billing", "Payment", "الباقات والدفع", "الدفع"), "V049");
  side(words("Investment profile", "الملف الاستثماري"), "V052");
  side(words("Store verification", "توثيق المتجر"), "V050");
  side(words("Shipping", "Shipping companies", "Manage shipping companies", "الشحن", "إدارة شركات الشحن"), "V037");
  side(words("Shipping settings", "إعدادات الشحن"), "V043");
  side(words("Notifications", "الإشعارات"), "V035");
  side(words("Security", "الأمان"), "V044");
  side(words("Appearance", "المظهر", "تخصيص المظهر"), "V045");
  side(words("Sign out", "Log out", "تسجيل الخروج"), "W004", { run: (el, demo) => demo.save({ signedIn: true }) });

  /* The logo goes to the home page. */
  add("*Vendor", ".vf-logo, span.brand, p.brand, div.brand, button.brand, strong.logo, span.logo, div.logo, strong[class*='fixture_logo'], .store-tools > strong, .navigation > strong",
    "W001", { when: inPlace, not: covered });

  /* ---------- V001-V009 new store ---------- */

  const steps = ["V001", "V002", "V003", "V004", "V005", "V006", "V007", "V008", "V009"];
  /* The account type chosen on V002 decides where the person goes. */
  const kinds = { merchant: "V003", customer: "W016", investor: "I001", supplier: "S001", factory: "F001", verify: "V050" };
  for (let i = 0; i < 8; i++) {
    add(steps[i], "form button[type=submit]", i === 1 ? () => kinds[document.querySelector("input[name=account]:checked")?.value] || "V003" : steps[i + 1],
      i === 7 ? { run: (el, demo) => demo.save({ store: true }) } : {});
    /* Only the later steps have a Back link. */
    if (i >= 5) add(steps[i], `a[href*='frame=v00${i}&']`, steps[i - 1]);
  }
  add("V001", "a[href*='frame=v002']", "V002");
  /* "Back to home" of a new store is the store's own home: the management centre. */
  add("V009", "a.button.primary", "V017", { run: (el, demo) => demo.save({ store: true, signedIn: true }) });
  enter.V009 = (demo) => demo.save({ store: true });

  /* ---------- V017 workspace chooser ---------- */

  ["V052", "V010", "V049", "V050", "V037", "V045"].forEach((to, i) => add("V017", `button.choice.k${i}`, to));

  /* ---------- V010 overview and V053 ---------- */

  add("V010", "button.setup-btn", "V050");
  add("V010", "button.primary.view", "W033");
  add("V010", "button.tile", "V057", { text: words("Add a product", "إضافة منتج") });
  add("V010", "button.tile", "V048", { text: words("Edit store details", "تعديل بيانات المتجر") });
  add("V010", "button.tile", "V051", { text: words("Upload documents", "رفع المستندات") });
  add("V010", "button.tile", "V037", { text: words("Set up shipping", "إعداد الشحن") });
  add("V010", "section.latest button.all", "V053",
    { run: (el, demo) => visit(demo, "V053") });
  add("V010", "button.mini:not(.kebab)", "V012", {
    run: (el, demo) => {
      const row = el.closest("tr");
      const no = demo.label(el).match(/\d+/)?.[0];
      demo.save({ vendorOrder: { no, name: row?.cells[1]?.textContent.trim() } });
    },
  });
  add("V053", "#demo-back", "V010");

  /* ---------- Orders and customers: list, drawer, dialog ---------- */

  /* The page opens its own drawer for the chosen row; the demo gives it its frame and a place in history. */
  const opened = (frame) => (el, demo) => {
    if (!document.querySelector("dialog.drawer[open]")) return false;
    history.pushState({ souqakDrawer: frame }, "", demo.address(frame));
    demo.frame = frame;
    return false;
  };
  const closing = (demo, list, drawer) => {
    const dialog = document.querySelector("dialog.drawer") || document.querySelector("dialog[aria-labelledby]:not(#souqak-demo-guide dialog)");
    if (!dialog) return;
    dialog.addEventListener("close", () => {
      if (history.state?.souqakDrawer) history.back();
      else if (demo.frame === drawer) demo.go(list);
    });
    addEventListener("popstate", () => {
      if (history.state?.souqakDrawer) return dialog.open ? undefined : location.reload();
      /* A demo panel closed over this same screen. */
      if (history.state?.demoBase === demo.frame) return;
      if (demo.frame === drawer && list) {
        demo.frame = list;
        dialog.close();
      }
    });
  };

  add("V011", "main [data-open]", "V012", { after: true, run: opened("V012") });
  add("V012", "dialog.drawer .x", "V011", { native: true });
  const setStatus = (demo, style, ar, en) => {
    const tag = document.querySelector("dialog.drawer .dr-tag");
    const no = document.querySelector("dialog.drawer .dr-no")?.textContent.replace(/\D/g, "");
    const cell = document.querySelector(`main [data-open="${no}"]`)?.closest("tr")?.querySelector("[class*='s-']");
    for (const item of [tag, cell]) {
      if (!item) continue;
      item.classList.remove("s-new", "s-busy", "s-done", "s-off");
      item.classList.add(style);
      item.textContent = demo.t(ar, en);
    }
    say(demo, "تغيّرت حالة الطلب في العرض التجريبي فقط.", "Order status changed in the demo only.");
    return false;
  };
  add("V012", "dialog.drawer .act.primary", undefined, { run: (el, demo) => setStatus(demo, "s-busy", "قيد التنفيذ", "Processing"), see: ".dr-tag.s-busy" });
  add("V012", "dialog.drawer .act.reject", undefined, { run: (el, demo) => setStatus(demo, "s-off", "ملغى", "Cancelled"), see: ".dr-tag.s-off" });
  enter.V011 = (demo) => closing(demo, "V011", "V012");
  enter.V012 = (demo) => {
    closing(demo, "V011", "V012");
    const chosen = demo.read().vendorOrder;
    if (!chosen?.no) return;
    const no = document.querySelector("dialog.drawer .dr-no");
    const name = document.querySelector("dialog.drawer .dr-name");
    if (no) no.textContent = `#${chosen.no}`;
    if (name && chosen.name) name.textContent = chosen.name;
    demo.save({ vendorOrder: null });
  };

  add("V013", "main [data-open]", "V014", { after: true, run: opened("V014") });
  add(["V013", "V014"], "main button.mini:not([data-open]):not(.kebab)", "V036", { when: inPlace, text: /^(Message|مراسلة)/ });
  add("V014", "dialog.drawer .x", "V013", { native: true });
  add("V014", "dialog.drawer .all-orders", "V011");
  add("V014", "dialog.drawer .act.primary", "V036");
  add("V014", "dialog.drawer .act.block", "V015");
  enter.V013 = (demo) => {
    closing(demo, "V013", "V014");
    if (!demo.read().blocked) return;
    say(demo, "حُظر العميل في العرض التجريبي فقط.", "Customer blocked in the demo only.");
    demo.save({ blocked: false });
  };
  enter.V014 = (demo) => closing(demo, "V013", "V014");

  /* The page opens its own question. */
  add("V015", "#cancel", "V014");
  add("V015", "#confirm button[data-en='Block customer']", "V013", { run: (el, demo) => demo.save({ blocked: true }) });
  enter.V015 = (demo) => {
    const reason = document.getElementById("unavailable");
    if (reason) reason.textContent = demo.t("بيانات تجريبية. لن يُحظر أحد فعلياً.", "Sample data. Nobody is really blocked.");
  };

  /* ---------- V016 coupons ---------- */

  add("V016", "button.add-btn", undefined, {
    run: () => { document.querySelector("main form input")?.focus(); return false; },
    see: "main form input:focus",
  });
  add("V016", "main form button.save", undefined, { see: "#demo-note:not([hidden])", run: () => { window.SouqakVendorSaveCoupon(); return false; } });

  /* ---------- V018-V020 wallet ---------- */

  add(["V018", "V020"], "button.white-button", "V019");
  add(["V018", "V020"], "button", "V019", { text: [/^Request withdrawal/, /^طلب سحب/] });
  add("V019", "dialog button.close", "V018", { native: true });
  add("V019", "dialog button", "V018", { text: words("Cancel", "إلغاء") });
  add("V019", "dialog button.confirm", "V020", {
    run: (el, demo) => {
      if (!window.SouqakVendorWithdraw()) return false;
      demo.save({ withdrawn: true });
    },
  });
  enter.V019 = (demo) => {
    document.querySelector("dialog[aria-labelledby='panel-title']")?.addEventListener("close", () => {
      if (demo.frame === "V019") demo.go("V018");
    });
    const reason = document.getElementById("panel-unavailable");
    if (reason) reason.textContent = demo.t("بيانات تجريبية. لا يتم تحويل أي مبلغ.", "Sample data. No money is moved.");
  };
  enter.V020 = (demo) => {
    if (demo.read().withdrawn) say(demo, "سُجّل طلب السحب في العرض التجريبي. لم يُحوَّل أي مبلغ.", "Withdrawal request recorded in the demo. No money was moved.");
    demo.save({ withdrawn: false });
  };

  /* ---------- V030-V032 suppliers, V036 chats ---------- */

  add(["V031", "V032"], "a[href*='v036']", "V036");
  add("V032", "button.btn.main", "V036");
  add("V032", "button.btn.grey", undefined, {
    see: "#demo-note",
    run: (el, demo) => { say(demo, "حُفظت المسودة في العرض التجريبي فقط.", "Draft saved in the demo only."); return false; },
  });

  /* ---------- V033-V034 investment ---------- */

  add(["V033", "V034"], "button", "V052", { text: words("Improve investment profile", "تحسين ملفك الاستثماري"), when: inPlace });
  add("V033", "main table button, table button", "V034", { text: words("View", "عرض") });
  add("V034", "dialog button.close", "V033", { native: true });
  enter.V034 = (demo) =>
    document.querySelector("dialog")?.addEventListener("close", () => {
      if (demo.frame === "V034") demo.go("V033");
    });

  /* ---------- every Vendor screen: its own language button, honest notes ---------- */

  const languageWords = /^(?:AR|EN)\b|^(?:Language:|اللغة:)|^(?:عربي|العربية|English)$|^(?:ع|EN)،/;
  /* Some phone pages hide their side menu and give nothing to open it with. This button shows that same menu. */
  const phoneMenu = (demo) => {
    if (!matchMedia("(max-width: 699px)").matches) return;
    const shown = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden" && element.getBoundingClientRect().right > 0 && element.getBoundingClientRect().left < innerWidth;
    const panel = [...document.querySelectorAll("nav, aside")].find((element) =>
      !element.closest("dialog") && !/crumb|pager/i.test(element.className) && element.querySelectorAll("li").length >= 3
      && ![...element.querySelectorAll("li, button")].some(shown)
      && !element.querySelector("button[aria-expanded]:not([class*=group])"));
    if (!panel || document.querySelector("dialog:modal")) return;
    const before = panel.getAttribute("style");
    const button = document.createElement("button");
    button.type = "button";
    button.id = "demo-menu";
    button.setAttribute("aria-expanded", "false");
    button.textContent = demo.t("القائمة", "Menu");
    Object.assign(button.style, {
      position: "fixed", insetInlineEnd: "16px", bottom: "16px", zIndex: "1001", minHeight: "44px", padding: "0 20px",
      border: "0", borderRadius: "22px", background: "#4b2a76", color: "#fff", font: "600 14px system-ui", cursor: "pointer",
    });
    button.addEventListener("click", () => {
      const openNow = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(openNow));
      button.textContent = openNow ? demo.t("إغلاق القائمة", "Close menu") : demo.t("القائمة", "Menu");
      if (!openNow) {
        if (before === null) panel.removeAttribute("style");
        else panel.setAttribute("style", before);
        return;
      }
      for (const [name, value] of Object.entries({
        display: "block", visibility: "visible", position: "fixed", inset: "0", transform: "none", width: "100%", "max-width": "none",
        height: "100%", "max-height": "none", overflow: "auto", "z-index": "1000", background: "#fff", padding: "16px 16px 96px",
      })) panel.style.setProperty(name, value, "important");
    });
    document.body.append(button);
  };

  /* Not an entry step: the other slice may have its own for these frames. */
  addEventListener("load", () => {
    const demo = SouqakDemo;
    if (demo.frames[demo.frame]?.area !== "Vendor") return;
    if (demo.frame === "V053") {
      const own = document.getElementById("language");
      if (demo.lang === "en" && document.documentElement.lang !== "en") own?.click();
      const back = document.createElement("button");
      back.type = "button";
      back.id = "demo-back";
      back.textContent = demo.t("العودة إلى النظرة العامة", "Back to the overview");
      Object.assign(back.style, { minHeight: "44px", padding: "8px 16px", cursor: "pointer" });
      document.querySelector("header")?.append(back);
    }
    /* Room under the last menu line, so that the Demo guide button does not lie on it. */
    document.body.style.paddingBottom = "72px";
    const buttons = [...document.querySelectorAll("header button")].filter((button) => languageWords.test(demo.label(button)));
    for (const button of buttons) {
      button.disabled = false;
      for (const name of ["aria-disabled", "aria-describedby", "title"]) button.removeAttribute(name);
      button.dataset.demoLanguage = "1";
    }
    document.addEventListener("click", (event) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-demo-language]")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      demo.save({ from: demo.frame });
      location.assign(address(demo, demo.frame, demo.lang === "en" ? "ar" : "en"));
    }, true);
    phoneMenu(demo);
    for (const note of document.querySelectorAll("header p")) {
      if (/navigation|التنقل/.test(note.textContent)) note.textContent = demo.t("معاينة ببيانات تجريبية. البحث غير متاح.", "Preview with sample data. Search is unavailable.");
    }
    /* A closed drawer of another page gives the header and menu back. */
    for (const dialog of document.querySelectorAll("dialog")) dialog.addEventListener("close", () => { demo.frame = demo.frame; });
  }, { once: true });

  SouqakDemo.routes({ rules, open, enter });
})();
