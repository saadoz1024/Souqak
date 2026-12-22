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
    let line = document.getElementById("demo-note");
    if (!line) {
      line = document.createElement("p");
      line.id = "demo-note";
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
    { from: "W017", on: "a.button", text: [/seller|investor/i, /كبائع|كمستثمر/], to: "V001" },
    { from: "W017", on: "a.button", text: [/shopper/i, /كعميل/], to: "W018", native: true },
    { from: "W018", on: "form button.primary", run: need(account), to: "W019", setup: [fill({ name: "Sample Shopper", phone: "000", country: "sa", year: "2000", month: "01", day: "01", password: "sample-only" })] },
    { from: "W019", on: "form button.primary", run: need(place), to: "W020", setup: [fill({ postcode: "00000", city: "1", address: "Sample street" })] },
    { from: "W020", on: "form button.primary", to: "W021", native: true },
    { from: "W020", on: "a[href*='frame=w021']", to: "W021", native: true },
    { from: "W021", on: ".finish button", run: () => demo.save({ signedIn: true }), to: "W001" },
  ];

  /* ---------- Basket W036-W038 ---------- */
  const emptyBasket = () => demo.save({ basket: [] });
  const dropOne = () => {
    const basket = demo.read().basket;
    if (basket?.length) demo.save({ basket: basket.slice(1) });
  };
  const quantity = (button) => {
    const count = button.closest(".stepper").querySelector(".qty");
    const text = count.lastChild;
    const now = Number(text.textContent.trim()) || 1;
    const up = button.dataset.label === "more";
    if (button.id === "ask" && now === 1) $("#remove").showModal();
    else text.textContent = ` ${Math.max(1, Math.min(99, now + (up ? 1 : -1)))}`;
    return false;
  };
  const shut = () => $("#remove")?.close();
  const basket = [
    { from: "W036", on: "button.clear", run: emptyBasket, to: "W037" },
    { from: "W036", on: "button.checkout", to: "W039" },
    { from: "W036", on: "button.demo-remove", to: "W038" },
    { from: "W037", on: "button.explore", to: "W001" },
    { from: "W038", on: "#confirm", run: dropOne, after: true },
    { from: "W038", on: "#keep, #close", back: true, to: "W036" },
    { from: "W038", on: "button.clear", run: emptyBasket, to: "W037", setup: [shut] },
    { from: "W038", on: "button.confirm, button.change", to: "W039", setup: [shut] },
    { from: "W038", on: "button.step", run: quantity, setup: [shut] },
  ];

  /* ---------- Checkout W039-W044 ---------- */
  const shipping = ["W039", "W040"];
  /* The address dialog belongs to the same page: tell the demo which of the two frames is showing. */
  const dialogFrame = () => (demo.frame = $("#address-dialog").open ? "W040" : "W039");
  const addressRow = (address) => {
    const rows = $(".addresses .addresses") ?? $("div.addresses");
    if (!rows || !address || rows.querySelector("[value=demo]")) return;
    const row = rows.lastElementChild.cloneNode(true);
    const radio = row.querySelector("input");
    radio.value = "demo";
    const text = radio.nextElementSibling;
    text.replaceChildren(document.createElement("strong"), document.createElement("span"));
    text.firstChild.textContent = address.name;
    text.lastChild.textContent = address.line;
    rows.append(row);
    radio.checked = true;
  };
  const saveAddress = (button) => {
    if (!filled(button.closest(".actions"), ["first", "last", "full"])) return false;
    const address = { name: `${$("#first").value} ${$("#last").value}`.trim(), line: $("#full").value.trim() };
    demo.save({ address });
    if (demo.read().from === "W050") demo.go("W050");
    else {
      addressRow(address);
      history.back();
    }
    return false;
  };
  const promo = (on) => () => {
    demo.save({ promo: on });
    $("#applied").setAttribute("aria-pressed", String(on));
    $("#standard").setAttribute("aria-pressed", String(!on));
    $("#promo-empty").hidden = on;
    $("#promo-filled").hidden = !on;
    $("#promo-success").hidden = !on;
    demo.frame = on ? "W042" : "W041";
    return false;
  };
  const choose = (chosen, all) => {
    for (const item of all) {
      item.classList.toggle("selected", item === chosen);
      if (item === chosen) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
  };
  const chooseCard = (button) => {
    const cards = button.closest("ul");
    choose(button.closest("li"), $$("li", cards));
    $$("li", cards).forEach((card) => $$("button", card)[1].setAttribute("aria-pressed", String(card.contains(button))));
    return false;
  };
  const pay = () => {
    demo.save({ paid: true, paying: true, basket: [] });
  };
  const checkout = [
    { from: "W039", on: "#add", after: true, run: () => (dialogFrame(), false), to: "W040", see: "#address-dialog[open]" },
    { from: "W040", on: "#address-dialog button.primary", run: saveAddress, to: "W039", see: "body:not(:has(#address-dialog[open]))", setup: [fill({ first: "Sample", last: "Shopper", full: "Sample street" })] },
    { from: "W040", on: "#address-dialog [data-dismiss]", to: "W039", native: true, see: "body:not(:has(#address-dialog[open]))" },
    { from: "W039", on: ".summary button.primary", to: "W041" },
    { from: "W041", on: 'button[data-en="Apply code"]', run: promo(true), to: "W042", see: "#promo-success" },
    { from: "W041", on: "#applied", run: promo(true), to: "W042", see: "#promo-success" },
    { from: "W042", on: "#standard", run: promo(false), to: "W041", see: "#promo-empty" },
    { from: ["W041", "W042"], on: ".order-action button", run: pay, to: "W043" },
    { from: ["W041", "W042"], on: 'button[data-en="Choose"]', run: chooseCard, see: "li.selected button[aria-pressed=true]" },
    { from: ["W041", "W042"], on: "li.method", run: (item) => (choose(item, $$("li.method")), false), see: "li.method.selected" },
    { from: "W043", on: "#show-receipt", to: "W044" },
    { from: "W044", on: "#show-processing", to: "W043" },
    { from: "W044", on: '.footer button[data-en="Back to home"]', to: "W001" },
    { from: "W044", on: '.footer button[data-en="Track order"]', to: "W047" },
  ];

  /* ---------- Account side menu, W045-W051 ---------- */
  const account45 = span(45, 49).filter((frame) => frame !== "W049");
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
    { from: "W049", not: to, on: "aside button", text, to },
    { from: "W050", not: to, on: "#sidebar li", text, to },
    { from: "W051", not: to, on: `.acc-item[data-item="${item}"]`, to },
  ]);
  const signOut = [/Sign out/, /تسجيل الخروج/];
  side.push(
    { from: account45, on: ".sidebar button", text: signOut, to: "W004" },
    { from: "W049", on: "aside button", text: signOut, to: "W004" },
    { from: "W050", on: ".side-item.logout", to: "W004" },
    { from: "W051", on: ".acc-logout", to: "W004" },
  );

  /* ---------- Account pages ---------- */
  const resetProfile = () => {
    $$(".fields input").forEach((input) => (input.value = input.defaultValue));
    $$(".fields select").forEach((select) => (select.selectedIndex = 0));
    $("#edit-status").textContent = t("أُعيدت البيانات التجريبية.", "The sample details are back.");
    return false;
  };
  const saveProfile = () => {
    const name = $(".fields input");
    const missing = !name.value.trim();
    name.setAttribute("aria-invalid", String(missing));
    if (missing) name.focus();
    $("#edit-status").textContent = missing
      ? t("الاسم الكامل مطلوب.", "The full name is needed.")
      : t("حُفظ التعديل في هذا العرض فقط.", "Saved in this demo only.");
    return false;
  };
  /* Order filters work on this page: the other filter pages are not demo screens. */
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
      none = document.createElement("p");
      none.className = "empty";
      $(".orders").after(none);
    }
    none.textContent = shown ? "" : t("لا توجد طلبات بهذه الحالة.", "No orders with this status.");
    none.hidden = !!shown;
    return false;
  };
  const cancelInList = (button) => {
    const status = button.closest("article").querySelector(".status");
    status.className = "status cancelled";
    status.textContent = t("ملغى", "Cancelled");
    button.remove();
    return false;
  };
  const cancelOrder = (button) => {
    const status = $(".metadata dd");
    status.textContent = t("ملغى", "Cancelled");
    status.dataset.cancelled = "1";
    $(".progress")?.remove();
    $(".cancel-note").textContent = t("أُلغي هذا الطلب التجريبي.", "This sample order was cancelled.");
    button.remove();
    return false;
  };
  const received = (button) => {
    $("#shipment-heading").textContent = t("أكدت استلام الطلب.", "You confirmed receipt.");
    $("#shipment-heading + p").textContent = t("طلب تجريبي: لم يُرسل شيء.", "Sample order: nothing was sent.");
    button.closest(".actions").remove();
    return false;
  };
  const removeCard = (button) => {
    button.closest("article").remove();
    const count = $$("article.card").length;
    $("#cards").textContent = t(`بطاقتك المحفوظة (${count})`, `Your saved cards (${count})`);
    return false;
  };
  const disconnect = (button) => {
    const wallet = button.closest("article");
    wallet.querySelector("h3 + p").textContent = t("غير مرتبط", "Not linked");
    wallet.querySelector(".actions").remove();
    return false;
  };
  const addressCount = () => {
    const count = $$("#cards article").length;
    $("#address-title").textContent = t(`عنوانك (${count})`, `Your addresses (${count})`);
  };
  const deleteAddress = (button) => {
    button.closest("article").remove();
    addressCount();
    return false;
  };
  const makeDefault = (button) => {
    const card = button.closest("article");
    const old = $$("#cards article").find((item) => item.querySelector(".default"));
    if (old) {
      const again = button.cloneNode(true);
      old.querySelector(".actions").prepend(again);
      card.querySelector(".identity").append(old.querySelector(".default"));
    } else {
      const badge = document.createElement("span");
      badge.className = "default";
      badge.textContent = t("افتراضي", "Default");
      card.querySelector(".identity").append(badge);
    }
    button.remove();
    return false;
  };
  const profile = { from: "W045", on: ".account button" };
  const pages = [
    { ...profile, text: ["Save changes", "حفظ التغييرات"], run: saveProfile, see: "#edit-status" },
    { ...profile, text: ["Reset all", "إعادة تعيين الكل"], run: resetProfile, see: "#edit-status" },
    { ...profile, text: ["Reset password", "إعادة تعيين كلمة المرور"], to: "W013" },
    { from: "W046", on: ".filters a", run: filterOrders, see: ".filters a[aria-current=page]" },
    { from: "W046", on: "article:has(.status.pending, .status.packing, .status.cancelled) .actions button", text: ["View details", "عرض التفاصيل"], to: "W047" },
    { from: "W046", on: "article:has(.status.shipped, .status.completed) .actions button", text: ["View details", "عرض التفاصيل"], to: "W048" },
    { from: "W046", on: "article .actions button", text: ["Cancel order", "إلغاء الطلب"], run: cancelInList, see: ".status.cancelled" },
    { from: "W046", on: "article .actions button", text: ["Contact support", "اتصل بالمسؤول"], to: "W051" },
    { from: "W047", on: ".stacked button", text: ["Cancel order", "إلغاء الطلب"], run: cancelOrder, see: "[data-cancelled]" },
    { from: "W047", on: '.switch a[href*="-completed"]', to: "W048", native: true },
    { from: "W048", on: '.switch a[href*="-detail"]', to: "W047", native: true },
    { from: "W048", on: ".shipment button", run: received, see: "#shipment-heading" },
    { from: "W049", on: "article.card button.remove", run: removeCard, see: "#cards" },
    { from: "W049", on: "article.wallet button.remove", run: disconnect, see: "#wallets" },
    { from: "W050", on: "button.delete", run: deleteAddress, see: "#address-title" },
    { from: "W050", on: "button.make-default", run: makeDefault, see: "#cards .default" },
    { from: "W050", on: "button.add", to: "W040" },
  ];

  const enter = {
    W015: () => demo.save({ signedIn: true }),
    W036: () => {
      followLanguage();
      /* The design draws no remove control here; this one leads to the remove question (W038). */
      const details = $(".product .details");
      if (!details) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "demo-remove";
      button.textContent = t("إزالة", "Remove");
      button.style.justifySelf = "start";
      details.append(button);
    },
    W037: followLanguage,
    W038: () => {
      const gift = $(".gift input");
      if (gift) {
        gift.disabled = false;
        gift.removeAttribute("aria-describedby");
        $("#why-gift").hidden = true;
      }
    },
    W039: () => shippingPage(),
    W040: () => shippingPage(),
    W043: () => {
      if (!demo.read().paying) return;
      demo.save({ paying: false });
      /* replace, so that Back from the receipt returns to payment and not to the spinner. */
      setTimeout(() => {
        demo.save({ from: "W043" });
        location.replace(demo.address("W044"));
      }, 1500);
    },
    W044: () => {
      $$(".footer p").forEach((line) => (line.hidden = true));
      /* Room to scroll, so that the Demo guide button does not sit on "Back to home". */
      $(".footer").style.paddingBlockEnd = "72px";
    },
    W041: () => paymentNotes(),
    W042: () => paymentNotes(),
    W045: () => {
      gone("#navigation-status, #recovery-status");
      $$(".fields [disabled]:not(button)").forEach((field) => (field.disabled = false));
      $("#edit-status").textContent = t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample details. Nothing is sent.");
    },
    W046: () => {
      gone("#navigation-status");
      $("#preview-scope").textContent = t("طلبات تجريبية. التقييم والاتصال بالسائق غير متاحين في هذا العرض.", "Sample orders. Reviews and contacting the driver are unavailable in this demo.");
    },
    W047: () => ($("#scope").textContent = t("المحادثة غير متاحة في هذا الطلب التجريبي.", "Chat is unavailable for this sample order.")),
    W048: () => ($("#scope").textContent = t("المحادثة والاتصال غير متاحين في هذا الطلب التجريبي.", "Chat and calls are unavailable for this sample order.")),
    W049: () => {
      followLanguage();
      gone("#profile-reason");
      $(".preview p").textContent = t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent.");
      $("#cards-reason").textContent = t("التعديل والإضافة غير متاحين", "Editing and adding are unavailable");
      $("#wallets-reason").textContent = t("الإدارة والربط غير متاحين", "Managing and connecting are unavailable");
    },
    W050: () => {
      $("#notice").textContent = t("عناوين شحن تجريبية. تعديل العنوان غير متاح في هذا العرض.", "Sample shipping addresses. Editing an address is unavailable in this demo.");
      const address = demo.read().address;
      if (!address) return;
      const card = $("#card-template").content.firstElementChild.cloneNode(true);
      card.querySelector("h3").textContent = address.name;
      card.querySelector(".street").textContent = address.line;
      card.querySelector(".phone").closest("p").remove();
      card.querySelector(".default").remove();
      card.querySelector(".make-default").textContent = t("تعيين كافتراضي", "Set as default");
      card.querySelector(".edit span:last-child").textContent = t("تعديل", "Edit");
      card.querySelector(".delete").setAttribute("aria-label", t("حذف العنوان", "Delete address"));
      $("#cards").insertBefore(card, $("#cards").lastElementChild);
      addressCount();
    },
  };
  /* Some of these pages style their notes so that `hidden` alone does not hide them. */
  function gone(selector) {
    $$(selector).forEach((note) => (note.style.display = "none"));
  }
  function paymentNotes() {
    $("#saved-reason").textContent = t("تعديل البطاقات غير متاح في هذا العرض.", "Editing cards is unavailable in this demo.");
  }
  let shippingReady = false;
  function shippingPage() {
    if (shippingReady) return;
    shippingReady = true;
    const next = $(".summary button.primary");
    next.textContent = t("المتابعة إلى الدفع", "Continue to payment");
    $("#draft-note").textContent = t("استخدم بيانات تجريبية. يبقى العنوان في هذا العرض حتى تغلق علامة التبويب.", "Use sample details. The address stays in this demo until you close the tab.");
    $("#adapted").hidden = true;
    addressRow(demo.read().address);
    addEventListener("popstate", () => {
      if (!$("#address-dialog").open && demo.read().from === "W050") return demo.go("W050");
      dialogFrame();
    });
  }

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
