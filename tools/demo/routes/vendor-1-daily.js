/* Slice C: vendor daily work, and the header and side menu of every Vendor screen. Sample data only. */
(() => {
  "use strict";
  const rules = [];
  const open = {};
  const enter = {};
  const add = (from, on, to, more = {}) => rules.push({ from, on, to, ...more });

  /* A short plain message for something the person just did, in the page's own font. It leaves by itself.
     The second file of this slice shows its messages with it too. */
  let leaving = 0;
  const say = (demo, ar, en) => {
    let box = document.getElementById("demo-note");
    if (!box) {
      box = document.createElement("p");
      box.id = "demo-note";
      box.setAttribute("role", "status");
      Object.assign(box.style, {
        position: "fixed", insetInline: "16px", bottom: "72px", margin: "0 auto", maxWidth: "420px", zIndex: "1100", pointerEvents: "none",
        padding: "12px 16px", borderRadius: "12px", background: "#1a144f", color: "#fff", textAlign: "center",
        font: "inherit", fontSize: "14px", fontWeight: "400", lineHeight: "1.5",
      });
    }
    box.textContent = demo.t(ar, en);
    box.hidden = false;
    const modals = document.querySelectorAll("dialog:modal");
    (modals[modals.length - 1] || document.body).append(box);
    clearTimeout(leaving);
    leaving = setTimeout(() => { box.hidden = true; }, 5000);
  };
  window.SouqakVendorSay = say;

  /* The design shows the buttons of a panel in full. On a low screen they would scroll away with the text above them. */
  const keepFoot = (foot) => {
    const scroller = foot.parentElement;
    const room = [foot, scroller].reduce((sum, element) => sum + parseFloat(getComputedStyle(element).paddingBottom), 0);
    scroller.style.paddingBottom = "0";
    Object.assign(foot.style, { position: "sticky", bottom: "0", zIndex: "1", paddingBottom: `${room}px`, background: "#fff" });
  };
  /* These pages lead Tab round by themselves and leave buttons out. The open dialog keeps it inside without them. */
  const freeTab = () => addEventListener("keydown", (event) => { if (event.key === "Tab") event.stopImmediatePropagation(); }, true);
  const phone = matchMedia("(max-width: 699px)").matches;

  /* V053 is one page for both languages, so its language goes in the address. */
  const address = (demo, frame, lang = demo.lang) => demo.address(frame, lang) + (frame === "V053" ? `&lang=${lang}` : "");
  const visit = (demo, frame) => {
    demo.save({ from: demo.frame });
    location.assign(address(demo, frame));
    return false;
  };

  /* ---------- Header and side menu, matched by what they say ---------- */

  const chrome =
    ":is(header,nav,aside,.side) :is(li:not(:has(a,button,li)),a,button):not([aria-expanded]), aside.sidebar p, aside.sidebar span.logout, .vf-logout, .vf-side .vf-back, .vf-side .vf-row";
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
  side(words("Plans and payment", "Plans and billing", "Packages and payment", "Payment", "الباقات والدفع", "الدفع"), "V049");
  side(words("Investment profile", "الملف الاستثماري"), "V052");
  side(words("Store verification", "توثيق المتجر"), "V050");
  side(words("Shipping", "Shipping companies", "Manage shipping companies", "الشحن", "إدارة شركات الشحن"), "V037");
  side(words("Shipping settings", "إعدادات الشحن"), "V043");
  /* The zones are a part of the shipping settings. */
  side(words("Shipping zones", "Shipping areas", "مناطق الشحن"), "V043", { run: (el, demo) => {
    if (demo.frame !== "V043") { demo.save({ toZones: true }); return true; }
    document.querySelector("section.zones").scrollIntoView();
    return false;
  } });
  side(words("Notifications", "الإشعارات"), "V035");
  side(words("Security", "الأمان"), "V044");
  side(words("Appearance", "المظهر", "تخصيص المظهر"), "V045");
  side(words("Sign out", "Log out", "تسجيل الخروج"), "W004", { run: (el, demo) => demo.save({ signedIn: true }) });

  /* V021 draws its header search, categories and tools as plain text. */
  add("V021", "header .store .category", "W003", { widths: [700, 9999] });
  add("V021", "header .store .search", "W031");
  add("V021", "header .store .tools", (el, demo) => (demo.read().basket?.length ? "W036" : "W008"), { widths: [700, 9999] });

  /* The site's logo goes to the home page. A logo or face inside a page or a panel belongs to a store, a person or a bank card. */
  const logos = ".vf-logo, span.brand, p.brand, div.brand, button.brand, strong.logo, span.logo, p.logo, div.logo, strong[class*='fixture_logo'], .store-tools > strong, .navigation > strong";
  add("*Vendor", `:is(${logos}):not(main *, dialog *)`, "W001", { when: inPlace, not: covered });

  /* ---------- V001-V009 new store ---------- */

  const steps = ["V001", "V002", "V003", "V004", "V005", "V006", "V007", "V008", "V009"];
  /* The account type chosen on V002 decides where the person goes. A supplier, factory or investor has no steps in the design. */
  const kinds = { merchant: "V003", customer: "W018", investor: "I001", supplier: "S001", factory: "F001", verify: "V050" };
  const account = () => document.querySelector("input[name=account]:checked")?.value;
  for (let i = 0; i < 8; i++) {
    add(steps[i], "form button[type=submit]", i === 1 ? () => kinds[account()] || "V003" : steps[i + 1],
      i === 7 ? { run: (el, demo) => demo.save({ store: true }) }
        : i === 1 ? { run: () => { if (SouqakEntry.UNDRAWN[account()]) SouqakEntry.join(account()); } } : {});
    /* Only the later steps have a Back link. */
    if (i >= 5) add(steps[i], `a[href*='frame=v00${i}&']`, steps[i - 1]);
  }
  add("V001", "a[href*='frame=v002']", "V002");
  /* V002 draws "step 1 of 7", the merchant's count. The shopper's own drawing of this step, W017, says "1 of 4" and W018 goes on
     with "2 of 4", so the count follows the chosen card. No count is drawn for the other kinds: they keep the drawn one. */
  const countSteps = () => {
    const pill = document.querySelector(".step-pill"), line = document.querySelector(".progress span");
    if (!pill || !line) return;
    const all = account() === "customer" ? 4 : 7;
    if (SouqakDemo.lang === "ar") pill.querySelector("bdi:last-of-type").textContent = all;
    else pill.textContent = `Step 1 of ${all}`;
    line.style.width = `${100 / all}%`;
  };
  enter.V002 = countSteps;
  document.addEventListener("change", (event) => { if (SouqakDemo.frame === "V002" && event.target.name === "account") countSteps(); });
  /* For walk.mjs: the round mark moves to the chosen card. */
  add("V002", ".kind:nth-child(3)", undefined, { native: true, see: ".kind:nth-child(3) .dot:checked" });
  /* "Back to home" of a new store is the store's own home: the management centre. */
  add("V009", "a.button.primary", "V017", { run: (el, demo) => { SouqakEntry.join("merchant"); demo.save({ store: true }); } });
  enter.V009 = (demo) => demo.save({ store: true });
  /* The design types 9, 4, 0 from the right. English reads the other way, so there the same digits start in the first box. */
  enter.V004 = (demo) => {
    if (demo.lang !== "en") return;
    document.querySelectorAll(".code .digit").forEach((box, i) => {
      box.querySelector("input").value = "940"[i] ?? "";
      box.classList.toggle("waiting", i === 3);
    });
  };

  /* ---------- V017 workspace chooser ---------- */

  ["V052", "V010", "V049", "V050", "V037", "V045"].forEach((to, i) => add("V017", `button.choice.k${i}`, to));

  /* ---------- V010 overview and V053 ---------- */

  /* V053 is the same dashboard with large order cards. */
  const dashboards = ["V010", "V053"];
  add(dashboards, "button.setup-btn", "V050");
  add(dashboards, "button.primary.view", "W033");
  add(dashboards, "button.tile", "V057", { text: words("Add a product", "إضافة منتج") });
  add(dashboards, "button.tile", "V048", { text: words("Edit store details", "تعديل بيانات المتجر") });
  add(dashboards, "button.tile", "V051", { text: words("Upload documents", "رفع المستندات") });
  add(dashboards, "button.tile", "V037", { text: words("Set up shipping", "إعداد الشحن") });
  add("V053", "section.latest button.all", "V011");
  add("V010", "section.latest button.all", "V053",
    { run: (el, demo) => visit(demo, "V053") });
  const carryOrder = {
    run: (el, demo) => {
      const row = el.closest("tr");
      demo.save({ vendorOrder: {
        no: digits(demo.label(el)), customer: row.sectionRowIndex, price: digits(row.cells[2].textContent),
        status: [...row.querySelector(".chip").classList].find((name) => name.startsWith("s-")),
      } });
    },
  };
  /* The cancelled order first, so that walk.mjs sees the status arrive in the drawer. */
  add(dashboards, "button.mini:not(.kebab)", "V012", { ...carryOrder, text: /1940/, see: "dialog.drawer[open] .dr-tag.s-off" });
  add(dashboards, "button.mini:not(.kebab)", "V012", carryOrder);

  /* ---------- Orders and customers: list, drawer, dialog ---------- */

  /* A changed status is kept by order number. The pages redraw rows and drawers from their own data. */
  const STATUS = { "s-new": ["جديد", "New"], "s-busy": ["قيد التنفيذ", "Processing"], "s-done": ["مكتمل", "Completed"], "s-off": ["ملغى", "Cancelled"] };
  const paintChip = (demo, chip, style) => {
    if (!chip || !STATUS[style]) return;
    /* The design draws the drawer tag of a new order in green. */
    const colour = style === "s-new" && chip.classList.contains("dr-tag") ? "s-done" : style;
    const [ar, en] = STATUS[style];
    if (chip.classList.contains(colour) && chip.textContent === demo.t(ar, en)) return;
    chip.classList.remove("s-new", "s-busy", "s-done", "s-off");
    chip.classList.add(colour);
    chip.textContent = demo.t(ar, en);
  };
  const digits = (text) => text?.match(/\d+/)?.[0];
  const paintOrders = (demo) => {
    const kept = demo.read().orderStatus ?? {};
    for (const row of document.querySelectorAll("main tbody tr")) {
      const no = row.querySelector("[data-open]")?.dataset.open || digits(row.cells[0]?.textContent);
      paintChip(demo, row.querySelector(".chip"), kept[no]);
    }
    const drawer = document.querySelector("dialog.drawer[open]");
    if (!drawer) return;
    const no = digits(drawer.querySelector(".dr-no, dl .num")?.textContent);
    paintChip(demo, drawer.querySelector(".dr-tag, dl .chip"), kept[no]);
  };

  /* The pages hide rows by the data they were drawn with. This looks once more, at what the rows show now, so that an order or a
     customer changed in the demo stands under its new tab. The number on each tab moves with it. */
  const CITY = ["riyadh", "jeddah", "riyadh", "dammam", "jeddah", "dammam", "riyadh"];
  /* V016 lists the orders of V011 without a status and a date: these are the seven, with the month. */
  const ORDER = [["new", 11], ["busy", 11], ["done", 10], ["done", 12], ["busy", 11], ["off", 12], ["done", 12]];
  const drawnState = (row) => row.querySelector(".chip")?.className.match(/\bs-(\w+)/)[1];
  const stateOf = (row) => drawnState(row) ?? SouqakDemo.read().orderStatus?.[digits(row.cells[0].textContent)]?.slice(2) ?? ORDER[row.dataset.i][0];
  const firstStates = () => { for (const row of document.querySelectorAll("main .grid tr[data-i]")) row.dataset.first = drawnState(row) ?? ORDER[row.dataset.i][0]; };
  const refilter = () => {
    const tabs = [...document.querySelectorAll("main .tabs button")];
    if (!tabs.length) return;
    const rows = [...document.querySelectorAll("main .grid tbody tr:not(.none)")];
    const field = (id) => document.getElementById(id);
    const words = (id) => (field(id)?.value ? field(id).selectedOptions[0].textContent.trim() : "");
    /* An active customer has the green mark of a completed order. */
    const fits = (key, state) => !key || key === "all" || state === (key === "on" ? "done" : key);
    const inCity = (row) => (row.dataset.i ? CITY[row.dataset.i] === field("f-city").value : row.querySelector("small").textContent.trim() === words("f-city"));
    const tab = tabs.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.tab;
    const search = field("q").value.trim().toLowerCase();
    for (const row of rows) {
      row.hidden = !(fits(tab, stateOf(row)) && fits((field("f-status") ?? field("f-state")).value, stateOf(row))
        && `${row.cells[0].textContent} ${row.querySelector("b").textContent}`.toLowerCase().includes(search)
        && (!field("f-period")?.value || ORDER[row.dataset.i][1] === Number(field("f-period").value)) && (!words("f-city") || inCity(row)));
    }
    const shown = rows.filter((row) => !row.hidden).length;
    document.querySelector("main .grid tr.none").hidden = shown > 0;
    const number = (element, value) => {
      const text = element.textContent.replace(/\d+/, value);
      if (text !== element.textContent) element.textContent = text;
    };
    number(document.querySelector("main p.sr[role=status]"), shown);
    for (const button of tabs) {
      const count = button.querySelector(".n, .count");
      button.dataset.first ??= digits(count.textContent);
      const now = rows.filter((row) => fits(button.dataset.tab, stateOf(row))).length;
      const first = rows.filter((row) => row.dataset.first && fits(button.dataset.tab, row.dataset.first)).length;
      number(count, Number(button.dataset.first) + now - first);
    }
  };
  /* The page answers a click, a key or a choice first: it draws a drawer or hides rows. */
  const afterPage = (run) => { for (const kind of ["click", "input", "change"]) document.addEventListener(kind, () => setTimeout(run, 0), true); };

  const keepStatus = (demo, no, style) => {
    demo.save({ orderStatus: { ...demo.read().orderStatus, [no]: style } });
    paintOrders(demo);
    refilter();
    say(demo, "تغيّرت حالة الطلب في العرض التجريبي فقط.", "Order status changed in the demo only.");
  };
  window.SouqakVendorOrderStatus = (no, style) => keepStatus(SouqakDemo, no, style);
  const orderPage = (demo) => {
    const paint = () => { paintOrders(demo); refilter(); };
    firstStates();
    paint();
    afterPage(paint);
  };
  /* For walk.mjs: this order was in progress. */
  for (const [from, see] of [["V011", " .chip.s-off"], ["V016", ":not([hidden])"]]) {
    add(from, "main .tabs [data-tab=off]", undefined, { native: true, setup: [(demo) => demo.save({ orderStatus: { 958673: "s-off" } })], see: `main tr[data-i='1']${see}` });
  }

  /* A customer is the same one in both languages: by the number in a sample name. */
  const customerKey = (name) => {
    const text = name.trim();
    const sample = text.match(/^(?:Sample customer|عميل تجريبي) (\d+)$/);
    return sample ? `#${sample[1]}` : text;
  };
  window.SouqakVendorBlockName = (name) => SouqakDemo.save({ blocking: customerKey(name) });
  const paintBlocked = (demo) => {
    const blocked = demo.read().blockedCustomers ?? [];
    const mark = (chip, ar, en) => {
      if (!chip) return;
      chip.classList.remove("s-done");
      chip.classList.add("s-off");
      chip.textContent = demo.t(ar, en);
    };
    for (const row of document.querySelectorAll("main tbody tr")) {
      const name = row.querySelector("b")?.textContent;
      if (name && blocked.includes(customerKey(name))) mark(row.querySelector(".chip"), "محظور", "Blocked");
    }
    const drawer = document.querySelector("dialog.drawer[open]");
    const name = drawer?.querySelector(".dr-name")?.textContent;
    if (name && blocked.includes(customerKey(name))) mark(drawer.querySelector(".dr-tag"), "عميل محظور", "Blocked customer");
  };
  const customerPage = (demo) => {
    const paint = () => { paintBlocked(demo); refilter(); };
    firstStates();
    /* The route that adds the demo's own customer rows runs after this step. */
    setTimeout(paint, 0);
    afterPage(paint);
  };
  /* For walk.mjs: this customer was active. */
  add("V013", "main .tabs [data-tab=off]", undefined, {
    native: true, setup: [(demo) => demo.save({ blockedCustomers: ["#3"] })], see: "main tr[data-i='2'] .chip.s-off",
  });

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

  /* For walk.mjs: a kept status is put back into a freshly drawn drawer. */
  add("V011", 'main [data-open="958673"]', "V012", {
    after: true, run: opened("V012"), see: "dialog.drawer[open] .dr-tag.s-off",
    setup: [(demo) => demo.save({ orderStatus: { 958673: "s-off" } })],
  });
  add("V011", "main [data-open]", "V012", { after: true, run: opened("V012") });
  add("V012", "dialog.drawer .x", "V011", { native: true });
  const setStatus = (demo, style) => {
    keepStatus(demo, digits(document.querySelector("dialog.drawer .dr-no")?.textContent), style);
    return false;
  };
  add("V012", "dialog.drawer .act.primary", undefined, { run: (el, demo) => setStatus(demo, "s-busy"), see: ".dr-tag.s-busy" });
  add("V012", "dialog.drawer .act.reject", undefined, { run: (el, demo) => setStatus(demo, "s-off"), see: ".dr-tag.s-off" });
  /* The order chosen on the overview is not in this list: the drawer takes its number, status and price. The overview has customers 1 to 5
     in this order; the names come from the rows here, so they are in the language of the page. */
  const chosenOrder = (demo) => {
    const chosen = demo.read().vendorOrder;
    const drawer = document.querySelector("dialog.drawer");
    if (!chosen?.no || !drawer) return;
    const set = (selector, text) => drawer.querySelectorAll(selector).forEach((item) => { item.textContent = text; });
    const sum = (amount) => demo.t(`${amount} ر.س`, `SAR ${amount}`);
    const names = [...new Set([...document.querySelectorAll("main tr[data-i] b")].map((name) => name.textContent))];
    set(".dr-no", `#${chosen.no}`);
    set(".dr-name", names[chosen.customer]);
    /* The overview has only one price: two products of half of it, no savings and free shipping. */
    set(".item .price", sum(chosen.price / 2));
    set(".sums .sub dd, .sums .total dd", sum(chosen.price));
    set(".sums .ship dd", demo.t("0 ر.س (مجاني)", "SAR 0 (free)"));
    drawer.querySelector(".sums .save").hidden = true;
    paintChip(demo, drawer.querySelector(".dr-tag"), demo.read().orderStatus?.[chosen.no] ?? chosen.status);
  };
  enter.V053 = (demo) => {
    /* The design has "View all" at the end of the card's first line. */
    document.querySelector(".latest .all").style.marginInlineStart = "auto";
    orderPage(demo);
  };
  enter.V010 = (demo) => {
    demo.save({ vendorOrder: null });
    enter.V053(demo);
  };
  enter.V016 = orderPage;
  const orderList = (demo) => {
    closing(demo, "V011", "V012");
    orderPage(demo);
    keepFoot(document.querySelector("dialog.drawer .dr-foot"));
    /* The whole hint does not fit on a phone. */
    if (phone && demo.lang === "en") document.getElementById("q").placeholder = "Order or customer...";
  };
  enter.V011 = (demo) => {
    demo.save({ vendorOrder: null });
    orderList(demo);
  };
  enter.V012 = (demo) => {
    chosenOrder(demo);
    orderList(demo);
  };

  /* The page draws the same figures for everybody: here they are those of the chosen row. */
  const fillCustomer = (at) => {
    const drawer = document.querySelector("dialog.drawer");
    const row = document.querySelector(`main tr[data-i="${at}"]`);
    if (!drawer || !row) return;
    const [, orders, spent, last] = [...row.cells].map((cell) => cell.textContent.trim());
    [last, orders, spent].forEach((text, i) => { drawer.querySelectorAll(".profile dd")[i].textContent = text; });
    const title = drawer.querySelector(".sales").previousElementSibling;
    title.textContent = title.textContent.replace(/\d+/, orders);
    /* Three of the orders, the newest on the day of the last one. Together they stay within the total. */
    const part = spent.replace(/\d+/, (sum) => Math.floor(sum / 3));
    for (const sale of drawer.querySelectorAll(".sales li")) {
      sale.querySelector(".price").textContent = part;
      sale.querySelector(".ref > span").textContent = last;
    }
  };
  const openCustomer = {
    after: true,
    run: (el, demo) => {
      fillCustomer(el.dataset.open);
      return opened("V014")(el, demo);
    },
  };
  /* For walk.mjs: this customer has 78 orders, the design's drawer says 220. */
  add("V013", 'main [data-open="5"]', "V014", { ...openCustomer, see: "dialog.drawer[open] .profile dd:text-is('78')" });
  add("V013", "main [data-open]", "V014", openCustomer);
  add(["V013", "V014"], "main button.mini:not([data-open]):not(.kebab)", "V036", { when: inPlace, text: /^(Message|مراسلة)/ });
  add("V014", "dialog.drawer .x", "V013", { native: true });
  add("V014", "dialog.drawer .all-orders", "V011");
  add("V014", "dialog.drawer .act.primary", "V036");
  add("V014", "dialog.drawer .act.block", "V015",
    { run: () => { window.SouqakVendorBlockName(document.querySelector("dialog.drawer .dr-name").textContent); } });
  const customerList = (demo) => {
    closing(demo, "V013", "V014");
    customerPage(demo);
    keepFoot(document.querySelector("dialog.drawer .dr-foot"));
  };
  enter.V013 = (demo) => {
    customerList(demo);
    if (!demo.read().blocked) return;
    say(demo, "حُظر العميل في العرض التجريبي فقط.", "Customer blocked in the demo only.");
    demo.save({ blocked: false });
  };
  enter.V014 = (demo) => {
    customerList(demo);
    /* Opened by itself, the drawer shows the third row. */
    fillCustomer(2);
  };

  /* The page opens its own question. */
  add("V015", "#cancel", "V014");
  add("V015", "#confirm button[data-en='Block customer']", "V013", {
    see: "main tbody tr:nth-child(3) .chip.s-off",
    run: (el, demo) => {
      /* Opened by itself, the question is about the customer the drawer of the design shows. */
      const name = demo.read().blocking ?? "#3";
      demo.save({ blocked: true, blocking: null, blockedCustomers: [...new Set([...(demo.read().blockedCustomers ?? []), name])] });
    },
  });
  enter.V015 = (demo) => {
    const dialog = document.getElementById("confirm");
    const block = dialog.querySelector(".choices button:not(#cancel)");
    /* The page paints this button red only while it is disabled. */
    Object.assign(block.style, { background: "var(--danger-bg)", color: "var(--danger-ink)", cursor: "pointer" });
    freeTab();
    dialog.addEventListener("cancel", () => demo.go("V014"));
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
  /* The wallet counts as the other dashboard screens do: nothing in the basket, no news, eight orders. */
  enter.V018 = () => {
    for (const count of document.querySelectorAll("header .count")) {
      count.textContent = "0";
      const button = count.closest("[aria-label]");
      button?.setAttribute("aria-label", button.getAttribute("aria-label").replace(/\d+/, "0"));
    }
    document.querySelectorAll(".sidebar .badge-count").forEach((count) => { count.textContent = "8"; });
  };
  enter.V019 = (demo) => {
    enter.V018();
    freeTab();
    const dialog = document.querySelector("dialog[aria-labelledby='panel-title']");
    dialog.addEventListener("close", () => {
      if (demo.frame === "V019") demo.go("V018");
    });
    keepFoot(dialog.querySelector(".panel-foot"));
    /* The page puts the focus on the close button, which then looks chosen. */
    dialog.tabIndex = -1;
    dialog.style.outline = "none";
    dialog.focus({ preventScroll: true });
    const reason = document.getElementById("panel-unavailable");
    if (reason) reason.textContent = demo.t("بيانات تجريبية. لا يتم تحويل أي مبلغ.", "Sample data. No money is moved.");
  };
  enter.V020 = (demo) => {
    enter.V018();
    if (demo.read().withdrawn) say(demo, "سُجّل طلب السحب في العرض التجريبي. لم يُحوَّل أي مبلغ.", "Withdrawal request recorded in the demo. No money was moved.");
    demo.save({ withdrawn: false });
  };

  /* ---------- V030-V032 suppliers, V036 chats ---------- */

  /* V031, V032 and V036 are drawn for the first supplier of V030, and V030 holds one language at a time. So the others are kept
     here in both, in the order of its cards: name, place, products, rating, orders. */
  const SUPPLIERS = [
    null,
    ["سوق .كوم", "Souq.com", "مصر", "Egypt", 210, 4.5, 789],
    ["الأسواق الحرة", "Duty free", "الأردن", "Jordan", 210, 4.2, 963],
    ["موقع نون", "Noon", "الإمارات", "United Arab Emirates", 567, 4.4, 654],
    ["أمازون", "Amazon", "الإمارات", "United Arab Emirates", 872, 4.9, 456],
    ["متجر 6th Street", "6th Street", "عمان", "Oman", 50, 4.1, 147],
    ["هارفي نيكولز", "Harvey Nichols", "الكويت", "Kuwait", 143, 4.6, 321],
    ["مكتبة جرير", "Jarir Bookstore", "السعودية", "Saudi Arabia", 320, 4.7, 123],
    ["موقع سنتر بوينت", "Centrepoint", "السعودية", "Saudi Arabia", 430, 4.3, 852],
  ];
  /* Before a person sorts the cards. */
  enter.V030 = () => document.querySelectorAll("main .cards > .card").forEach((card, at) => { card.dataset.demoSupplier = at; });
  const openSupplier = {
    run: (el, demo) => {
      const card = el.closest(".card");
      demo.save({ supplier: { at: Number(card.dataset.demoSupplier), cover: card.querySelector(".cover")?.dataset.artKey } });
    },
  };
  const third = ".hero[data-demo-supplier='2']";
  add("V030", ".card[data-demo-supplier='2'] a[href*='v031']", "V031", { ...openSupplier, see: third });
  add("V030", ".card a[href*='v031']", "V031", openSupplier);
  /* The button at the top asks no supplier in particular: the design's own one is shown. */
  add("V030", ".head a[href*='v032']", "V032", { run: (el, demo) => demo.save({ supplier: null }) });
  enter.V036 = (demo) => {
    /* On a phone the list of chats scrolls: it ends on a whole row, the fourth. */
    if (matchMedia("(max-width: 899px)").matches) document.querySelector(".plist").style.maxBlockSize = "308px";
    enter.V031(demo);
  };
  enter.V031 = enter.V032 = (demo) => {
    const { at, cover } = demo.read().supplier ?? {};
    if (!SUPPLIERS[at]) return;
    const [ar, en, placeAr, placeEn, products, rating, orders] = SUPPLIERS[at];
    const name = demo.t(ar, en);
    const crumb = document.querySelector("nav.crumbs li:nth-child(3) > *");
    if (crumb) crumb.textContent = name;
    /* The chat names the supplier only in its breadcrumb. */
    const hero = document.querySelector("main .hero");
    if (!hero) return;
    hero.dataset.demoSupplier = at;
    /* The words stand beside a picture that stays. */
    const write = (selector, text) => { [...hero.querySelector(selector).childNodes].find((node) => node.nodeType === 3 && node.textContent.trim()).textContent = text; };
    write("#hero-name", name);
    write(".place", demo.t(placeAr, placeEn));
    hero.querySelectorAll(".facts bdi").forEach((figure, i) => { figure.textContent = [products, rating, orders][i]; });
    hero.querySelector(".heart").setAttribute("aria-label", demo.t(`إضافة إلى المفضلة: ${ar}`, `Add to favourites: ${en}`));
    /* The same photo as on the card. art.js takes the first entry that fits a box. */
    if (cover) window.SOUQAK_ART.frames[demo.frame].unshift({ on: ".hero > .hero-pic", art: cover, fit: "cover", keep: true });
    /* The only flag there is a Saudi one. */
    hero.querySelector(".hero-t .flag").hidden = placeEn !== "Saudi Arabia";
    /* The figures below the name of V031 agree with it. */
    const figures = document.querySelectorAll("main .kpis bdi");
    if (figures.length) [figures[1].textContent, figures[2].textContent] = [products, orders];
    const count = document.querySelector("main .tools .count");
    if (count) count.textContent = demo.t(`${products} منتج`, `${products} products`);
  };
  /* For walk.mjs: the chosen supplier stays the same one between the pages' own links. */
  const sameSupplier = { native: true, setup: [(demo) => demo.save({ supplier: { at: 2 } })], see: third };
  add("V031", ".hero a[href*='v032']", "V032", sameSupplier);
  add("V032", "nav.crumbs a[href*='v031']", "V031", sameSupplier);
  add("V036", "nav.crumbs a[href*='v031']", "V031", sameSupplier);
  add(["V031", "V032"], "a[href*='v036']", "V036");
  add("V032", "button.btn.main", "V036");
  add("V032", "button.btn.grey", undefined, {
    see: "#demo-note",
    run: (el, demo) => { say(demo, "حُفظت المسودة في العرض التجريبي فقط.", "Draft saved in the demo only."); return false; },
  });

  /* ---------- V033-V034 investment ---------- */

  add(["V033", "V034"], "button", "V052", { text: words("Improve investment profile", "تحسين ملفك الاستثماري"), when: inPlace });
  /* For walk.mjs: a declined request still says so when it is opened again. */
  add("V033", "main tbody tr:nth-child(2) button", "V034", {
    setup: [(demo) => demo.save({ declined: [1] })], see: "dialog[open] .drawer-header .status:not(.new):not(.review)",
  });
  add("V033", "main table button, table button", "V034", { text: words("View", "عرض") });
  add("V034", "dialog button.close", "V033", { native: true });
  enter.V034 = (demo) =>
    document.querySelector("dialog")?.addEventListener("close", () => {
      if (demo.frame === "V034") demo.go("V033");
    });

  /* ---------- every Vendor screen: its own language button, honest notes ---------- */

  const languageWords = /^(?:AR|EN)\b|^(?:Language:|اللغة:)|^(?:عربي|العربية|English)$|^(?:ع|EN)،/;
  /* A header without a language button gets one. V033 only names the language; the wallet hides its own on a phone. */
  const languageButton = (demo) => {
    const shown = (element) => element.getClientRects().length > 0;
    for (const name of document.querySelectorAll("header .utility > span")) if (languageWords.test(demo.label(name))) name.hidden = true;
    const own = [...document.querySelectorAll("a[hreflang], a.language, #language, header button")].some((element) =>
      shown(element) && (element.matches("a, #language") || languageWords.test(demo.label(element))));
    const wide = document.querySelector("header .utility");
    const place = wide && shown(wide) ? wide : document.querySelector("header .masthead .tools, header .masthead");
    if (own || !place) return;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = demo.t("EN", "العربية");
    button.lang = demo.t("en", "ar");
    button.setAttribute("aria-label", demo.t("EN، English", "العربية"));
    button.dataset.demoLanguage = "1";
    Object.assign(button.style, {
      flex: "none", minWidth: "44px", minHeight: "44px", padding: "0 8px", border: "0", background: "none", color: "inherit", font: "inherit", fontWeight: "500", cursor: "pointer",
    });
    place.append(button);
  };
  /* The click listener below does the work; this lets walk.mjs test every button of this kind. */
  add("*Vendor", "header [data-demo-language]", (el, demo) => demo.frame, { native: true, lang: "other", when: visibleInPlace });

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
      border: "0", borderRadius: "22px", background: "#4b2a76", color: "#fff", font: "inherit", fontSize: "14px", fontWeight: "600", cursor: "pointer",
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
    }
    /* Room under the last menu line, so that the Demo guide button does not lie on it. The white menu itself still ends with the page. */
    const foot = [...document.querySelectorAll(".vf-side, .sidebar")].find((menu) => menu.getClientRects().length > 0) ?? document.body;
    foot.style.paddingBottom = `${parseFloat(getComputedStyle(foot).paddingBottom) + 72}px`;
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
    languageButton(demo);
    phoneMenu(demo);
    for (const note of document.querySelectorAll("header p")) {
      if (/navigation|التنقل/.test(note.textContent)) note.hidden = true;
    }
    /* A closed drawer of another page gives the header and menu back. */
    for (const dialog of document.querySelectorAll("dialog")) dialog.addEventListener("close", () => { demo.frame = demo.frame; });
  }, { once: true });

  SouqakDemo.routes({ rules, open, enter });
})();
