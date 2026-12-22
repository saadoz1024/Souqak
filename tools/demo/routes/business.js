/* Slice E: supplier S001-S018, factory F001-F003, investor I001-I006, with their headers and side menus. */
(() => {
  "use strict";

  const BUSINESS = ["*Supplier", "*Factory", "*Investor"];
  /* Frames whose header and menu are behind a dialog, or are not drawn. */
  const COVERED = ["S006", "S007", "S011", "S013", "F003", "I004"];
  /* The menu button that phones get, see addMenu. It does nothing where the menu is already shown. */
  const PHONE_MENU = ["#souqak-menu"];
  const FRAMES = [
    ...Array.from({ length: 18 }, (_, i) => `S${String(i + 1).padStart(3, "0")}`),
    "F001", "F002", "F003", "I001", "I002", "I003", "I004", "I005", "I006",
  ];

  const note = (demo, id, ar, en) => {
    const element = document.getElementById(id);
    if (element) element.textContent = demo.t(ar, en);
  };
  /* The list page the person came from is one step back, so closing keeps the history short. */
  const cameFrom = (frames) => {
    try { return frames.includes(new URL(document.referrer).searchParams.get("demo")); } catch { return false; }
  };
  const stepBack = (frames) => () => {
    if (!cameFrom(frames) || history.length < 2) return true;
    history.back();
    return false;
  };
  const closeTo = (frame, lists = [frame]) => ({ run: stepBack(lists), to: frame });
  const leave = (demo, frame, lists = [frame]) => { if (stepBack(lists)()) demo.go(frame); };

  /* ---------- header and side menus ---------- */
  const header = [
    { from: BUSINESS, not: [...COVERED, "F001"], on: ".vf-actions .vf-action:last-child", to: "V017" },
    { from: BUSINESS, not: COVERED, on: ".vf-logo, .masthead .brand", to: "W001" },
    { from: BUSINESS, not: [...COVERED, "F001"], on: ".vf-logout", to: "W011", run: (element, demo) => { demo.save({ signedIn: false }); }, setup: PHONE_MENU },
    { from: "F001", on: "#side-menu button", text: ["تسجيل الخروج", "Sign out"], to: "W011", run: (element, demo) => { demo.save({ signedIn: false }); }, setup: PHONE_MENU },
  ];
  const item = (from, not, names, to) => ({
    from, not, to, setup: PHONE_MENU,
    on: ".vf-side .vf-menu li",
    text: new RegExp(`^(${names.join("|")})(\\s?\\d+)?$`),
  });
  const menus = [
    item("*Supplier", COVERED, ["الرئيسية", "Home"], "S001"),
    item("*Supplier", COVERED, ["الطلبات", "Orders"], "S010"),
    item("*Supplier", COVERED, ["المنتجات", "Products"], "S009"),
    item("*Supplier", COVERED, ["عروض الاسعار", "Quotes"], "S002"),
    item("*Supplier", COVERED, ["الرسائل", "Messages"], "S008"),
    item("*Supplier", COVERED, ["المحفظة", "Wallet"], "S012"),
    item("*Supplier", COVERED, ["المصانع", "Factories"], "S014"),
    item("F002", [], ["الرئيسية", "Home"], "F001"),
    item("F002", [], ["طلبات التصنيع", "Manufacturing requests"], "F002"),
    item("*Investor", COVERED, ["الرئيسية", "Home"], "I001"),
    item("*Investor", [...COVERED, "I005"], ["الرسائل", "Messages"], "I006"),
    item("*Investor", [...COVERED, "I005"], ["استكشف المتاجر", "Explore stores"], "I003"),
    /* I005 draws the longer menu. Its breadcrumb leads to the same list as "Suppliers". */
    item("I005", [], ["الموردين", "Suppliers"], "I003"),
    item("I005", [], ["الاستثمار", "Investment"], "I001"),
    { from: "F001", on: "#side-menu button", text: ["الرئيسية", "Overview"], to: "F001", setup: PHONE_MENU },
    { from: "F001", on: "#side-menu button", text: ["طلبات التصنيع", "Manufacturing Requests"], to: "F002", setup: PHONE_MENU },
  ];

  /* ---------- supplier ---------- */
  const supplier = [
    { from: "S001", on: ".quick button", text: [/^إنشاء عرض سعر/, /^Create a quote/], to: "S003" },
    { from: "S001", on: ".quick button", text: [/^تحديث المخزون/, /^Update inventory/], to: "S009" },
    { from: "S001", on: ".quick button", text: [/^الرسائل/, /^Messages/], to: "S008" },
    { from: "S001", on: ".requests .k-link", to: "S002" },
    { from: "S001", on: ".best .k-link, .alerts .k-link", to: "S009" },
    { from: "S002", on: ".l-main", to: "S003" },

    /* The steps of a quote move by themselves. */
    { from: "S003", on: ".q-foot a.q-main", to: "S004", native: true },
    { from: "S003", on: ".q-foot button.q-line-btn", to: "S002" },
    { from: "S004", on: "#open-picker", to: "S007" },
    { from: "S004", on: ".q-foot a.q-main", to: "S005", native: true },
    { from: ["S004", "S005"], on: ".q-change", to: "S003", native: true },
    { from: "S004", on: ".q-foot a.q-line-btn", to: "S003", native: true },
    { from: "S005", on: ".q-foot a.q-line-btn", to: "S004", native: true },
    /* The picker closes by itself, over S004. It stays open while the choice is not valid. */
    {
      from: "S007", on: "#apply, .q-close, .q-dialog-foot [data-close]", after: true,
      ok: () => document.getElementById("picker").hidden,
      run: (element, demo) => { demo.frame = "S004"; },
    },
    /* A shipping cost the page refuses also stops the sending. */
    { from: "S005", on: ".q-send", to: "S006", run: () => !document.querySelector("#ship[aria-invalid='true']") },
    { from: "S006", on: "#close", to: "S002" },
    { from: "S006", on: ".actions button:first-child", to: "S002" },
    {
      from: "S006", on: ".actions button:last-child", to: "S003",
      run: () => { try { sessionStorage.removeItem("souqak-s003-quote"); } catch { /* nothing kept */ } },
    },

    { from: "S008", on: "a.btn.main", to: "S003", native: true },

    {
      from: "S010", on: "[data-open]", to: "S011",
      run: (element, demo) => { demo.save({ order: { at: element.dataset.open, value: element.closest("tr").querySelector("td.k-small").innerText.trim() } }); },
    },
    { from: "S011", on: ".d-close", ...closeTo("S010") },

    { from: "S012", on: "#withdraw", to: "S013" },
    { from: "S013", on: ".w-close, .w-cancel", ...closeTo("S012") },
    {
      from: "S013", on: ".w-main", see: "#w-note",
      run: (element, demo) => {
        if (document.querySelector("#amount[aria-invalid='true']")) return false;
        note(demo, "w-note", "عرض تجريبي: لم يُحوَّل أي مبلغ ولم يتغير رصيدك.", "Demo only: no money was transferred and your balance has not changed.");
        document.getElementById("w-note").setAttribute("role", "status");
        document.getElementById("w-note").scrollIntoView({ block: "nearest" });
      },
    },

    { from: "S014", on: "a.btn.main", to: "S016", native: true },
    { from: "S014", on: "a.btn.tint", to: "S015", native: true },
    { from: "S015", on: "a.backbtn", to: "S014", native: true },
    { from: "S015", on: "a.btn.main", to: "S016", native: true },
    /* The page's own link leaves out the frame, so the demo would not know where it is. */
    { from: "S015", on: "a.btn.soft", to: "S008" },
    { from: "S016", on: ".actions a.btn.main", to: "S017", native: true },
    { from: "S017", on: ".actions a.btn.line", to: "S016", native: true },
    { from: "S017", on: ".actions a.btn.main", to: "S018", native: true },
    { from: "S018", on: ".actions a.btn.line", to: "S017", native: true },
    { from: ["S017", "S018"], on: ".steps li:nth-child(1) a", to: "S016", native: true },
    { from: ["S016", "S018"], on: ".steps li:nth-child(2) a", to: "S017", native: true },
    { from: ["S016", "S017"], on: ".steps li:nth-child(3) a", to: "S018", native: true },
    {
      from: "S018", on: ".actions button.btn.main", see: "#save-note",
      run: (element, demo) => {
        note(demo, "save-note", "اكتمل الطلب التجريبي. هذا عرض فقط، ولم يُرسل أي شيء إلى المصنع.", "Your sample request is complete. This is a demo, so nothing was sent to a factory.");
        const line = document.getElementById("save-note");
        line.setAttribute("role", "status");
        line.scrollIntoView({ block: "nearest" });
      },
    },
  ];

  /* ---------- factory ---------- */
  const factory = [
    { from: "F001", on: "#manufacturing-requests", to: "F002" },
    { from: "F001", on: "[aria-labelledby='requests-title'] .panel-heading button", to: "F002" },
    {
      from: "F001", on: "#request-rows button", to: "F003",
      run: (element, demo) => { demo.save({ request: element.closest("tr, li").querySelector("bdi").textContent }); },
    },
    {
      from: "F002", on: "[data-view]", to: "F003",
      run: (element, demo) => { demo.save({ request: element.closest("tr").dataset.key }); },
    },
    { from: "F003", on: ".drawer-x", ...closeTo("F002", ["F001", "F002"]) },
  ];

  /* ---------- investor ---------- */
  const investor = [
    { from: "I001", on: "a.act[href*='frame=i003']", to: "I003", native: true },
    { from: "I001", on: "a.act[href*='/i002/']", to: "I002", native: true },
    { from: "I001", on: "a.act[href*='/i006/']", to: "I006", native: true },
    { from: "I001", on: "a.sq.eye", to: "I005", native: true },
    { from: ["I005", "I006"], on: "a[href*='/i001/']", to: "I001", native: true },
    { from: ["I005", "I006"], on: "a[href*='frame=i003']", to: "I003", native: true },
    { from: "I005", on: "a[href*='/i002/']", to: "I002", native: true },
    { from: "I005", on: "a[href*='/i006/']", to: "I006", native: true },
    { from: "I006", on: "a[href*='/i005/']", to: "I005", native: true },
    { from: "I003", on: ".unlock", to: "I004" },
    { from: "I004", on: "#plans .close", ...closeTo("I003") },
  ];

  /* ---------- what a frame needs when it opens ---------- */
  /* The galleries hide the side menu on narrow windows and draw no button for it. */
  const addMenu = (demo) => {
    const side = document.querySelector(".vf-side, .sidebar");
    const bar = document.querySelector(".vf-bar, .masthead");
    if (!side || !bar) return;
    const button = document.createElement("button");
    button.type = "button";
    button.id = "souqak-menu";
    button.textContent = demo.t("☰ القائمة", "☰ Menu");
    button.setAttribute("aria-expanded", "false");
    Object.assign(button.style, { minHeight: "44px", padding: "0 14px", border: "1px solid #d1d5de", borderRadius: "8px", background: "#fff", color: "inherit", font: "inherit", cursor: "pointer" });
    bar.prepend(button);
    let narrow = false;
    /* Open, the menu takes the full width above the content instead of pushing the page sideways. */
    const show = (open) => {
      side.style.display = open ? "block" : "";
      Object.assign(side.parentElement.style, open ? { display: "flex", flexDirection: "column", alignItems: "stretch" } : { display: "", flexDirection: "", alignItems: "" });
      side.style.width = open ? "100%" : "";
      side.style.boxSizing = open ? "border-box" : "";
      button.setAttribute("aria-expanded", String(open));
    };
    const fit = () => {
      show(false);
      narrow = getComputedStyle(side).display === "none";
      button.style.display = narrow ? "" : "none";
      /* Room under the last control, so that the floating Demo guide button does not cover it. */
      const content = document.querySelector(".vf-content, main");
      if (content) content.style.paddingBlockEnd = narrow ? "72px" : "";
    };
    button.addEventListener("click", () => {
      if (!narrow) return;
      show(button.getAttribute("aria-expanded") !== "true");
    });
    let width = innerWidth;
    addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; fit(); } });
    fit();
  };

  /* A page that changes its own language in place would leave the demo in the old one. */
  const wholeLanguage = (demo) => {
    document.getElementById("language")?.addEventListener("click", () => demo.go(demo.frame, demo.lang === "ar" ? "en" : "ar"));
  };

  /* Escape or a click beside a drawer goes back to its list, like the close button. */
  const drawerExits = (demo, frame, shade, list, lists) => {
    const open = () => demo.frame === frame && document.querySelector(shade);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && open()) leave(demo, list, lists); }, true);
    document.addEventListener("click", (event) => { if (open() && event.target.matches?.(shade)) leave(demo, list, lists); }, true);
  };

  /* On phones the floating Demo guide button would cover the buttons at the foot of a drawer. */
  const clearGuide = (selector) => {
    const foot = document.querySelector(selector);
    if (foot && innerWidth < 700) foot.style.paddingBlockEnd = "68px";
  };

  const arrive = {
    S001: (demo) => note(demo, "quick-note", "إضافة المنتج غير متاحة في هذا العرض.", "Adding a product is unavailable in this demo."),
    S004: (demo) => note(demo, "foot-note", "حفظ المسودة غير متاح في هذا العرض.", "Saving a draft is unavailable in this demo."),
    S005: (demo) => note(demo, "foot-note", "حفظ المسودة غير متاح. في هذا العرض لا يُرسل أي شيء.", "Saving a draft is unavailable. This demo sends nothing."),
    S007: (demo) => {
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && demo.frame === "S007") setTimeout(() => { demo.frame = "S004"; }, 0);
      }, true);
    },
    S011: (demo) => {
      const { order } = demo.read();
      /* Show the order that was chosen in the list, not the first one. */
      if (order && cameFrom(["S010"])) {
        document.querySelector(".d-close")?.click();
        document.querySelector(`#rows [data-open="${order.at}"]`)?.click();
        const value = document.querySelector(".d-grid .d-box dd");
        if (value && order.at !== "0") value.textContent = order.value;
      }
      clearGuide(".d-foot");
      drawerExits(demo, "S011", ".k-overlay", "S010");
    },
    S013: (demo) => {
      note(demo, "w-note", "تغيير الحساب غير متاح. في هذا العرض لا يُحوَّل أي مبلغ.", "Changing the account is unavailable. This demo transfers no money.");
      clearGuide(".w-foot");
      drawerExits(demo, "S013", ".k-overlay", "S012");
    },
    F001: (demo) => {
      /* The page draws its own texts again when its language changes, so this follows the language first. */
      wholeLanguage(demo);
      note(demo, "fixture-note", "بيانات تجريبية. بعض الإجراءات غير متاحة في هذا العرض.", "Sample data. Some actions are unavailable in this demo.");
      note(demo, "action-note", "الطلب الجديد وعرض السعر والتقارير غير متاحة هنا.", "New request, quotes and reports are unavailable here.");
    },
    F003: (demo) => {
      const { request } = demo.read();
      if (request && cameFrom(["F001", "F002"])) {
        const row = document.querySelector(`tr[data-key="${CSS.escape(request)}"] [data-view]`);
        if (row) {
          document.querySelector(".drawer-x")?.click();
          row.click();
        } else {
          const number = document.querySelector(".drawer header p bdi");
          if (number) number.textContent = `#${request}`;
        }
      }
      clearGuide(".drawer footer");
      drawerExits(demo, "F003", ".shade", "F002", ["F001", "F002"]);
    },
    I004: (demo) => {
      document.getElementById("plans")?.addEventListener("close", () => { if (demo.frame === "I004") leave(demo, "I003"); });
    },
  };

  const enter = Object.fromEntries(FRAMES.map((frame) => [frame, (demo) => {
    addMenu(demo);
    const logo = document.querySelector(".vf-logo");
    if (logo) {
      logo.setAttribute("role", "link");
      logo.setAttribute("aria-label", demo.t("سوقك، الصفحة الرئيسية", "Souqak home page"));
    }
    note(demo, "vf-reason", "عرض تجريبي ببيانات تجريبية: البحث والسلة والإشعارات غير متاحة.", "Demo with sample data: search, cart and notifications are unavailable.");
    arrive[frame]?.(demo);
  }]));

  SouqakDemo.routes({ rules: [...header, ...menus, ...supplier, ...factory, ...investor], enter });
})();
