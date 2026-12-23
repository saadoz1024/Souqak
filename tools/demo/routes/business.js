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

  /* A drawer opened from a list stays over that list. The page itself closes it; Back closes it too. */
  let over = null;
  const overList = (demo, list, frame, shade, close, back = 1) => {
    if (over || !document.querySelector(shade)) return;
    over = { popped: false };
    demo.frame = frame;
    history.pushState({ souqakDrawer: true }, "");
    const popped = () => {
      /* A step back from the demo's own panel lands on the drawer again. */
      if (!over || over.popped || history.state?.souqakDrawer || history.state?.souqakPanel) return;
      over.popped = true;
      document.querySelector(close)?.click();
    };
    addEventListener("popstate", popped);
    const watch = new MutationObserver(() => {
      if (document.querySelector(shade)) return;
      watch.disconnect();
      removeEventListener("popstate", popped);
      /* Back has already taken one of the steps. */
      const steps = over.popped ? back - 1 : back;
      over = null;
      demo.frame = list;
      if (steps) history.go(-steps);
    });
    watch.observe(document.body, { childList: true });
  };

  /* ---------- header and side menus ---------- */
  const header = [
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
    /* A shipping cost the page refuses also stops the sending. The confirmation says it was kept. */
    {
      from: "S005", on: ".q-send", to: "S006", see: "#done-text[data-souqak-kept]",
      run: (element, demo) => {
        if (document.querySelector("#ship[aria-invalid='true']")) return false;
        keepQuote(demo);
        demo.go("S006");
        return false;
      },
    },
    { from: "S006", on: "#done [data-close]", to: "S002", run: () => { dropQuote(); } },
    { from: "S006", on: "#done .d-actions .q-main", to: "S002", run: () => { dropQuote(); } },
    { from: "S006", on: "#done #new", to: "S003", run: () => { dropQuote(); } },

    { from: "S008", on: "a.btn.main", to: "S003", native: true },

    {
      from: "S010", on: "[data-open]", to: "S011", after: true,
      run: (element, demo) => {
        overList(demo, "S010", "S011", ".k-overlay", ".d-close");
        const { cells } = element.closest("tr");
        /* The design's first order has another value and date in its drawer than in its row. */
        const [value, date] = document.querySelectorAll(".k-drawer .d-grid dd");
        value.firstElementChild.textContent = money(demo, amount(cells[5]).toLocaleString("en-US"));
        date.textContent = plain(cells[6]);
        const id = plain(document.querySelector("#d-title bdi"));
        const change = kept(demo).orders?.[id];
        if (change) showOrder(demo, id, change);
        clearGuide(".d-foot");
        return false;
      },
    },
    { from: "S011", on: ".d-close", when: () => !over, ...closeTo("S010") },

    { from: "S012", on: "#withdraw", to: "S013" },
    { from: "S013", on: ".w-close, .w-cancel", ...closeTo("S012") },
    {
      from: "S013", on: ".w-main", see: "#w-note",
      run: (element, demo) => {
        if (document.querySelector("#amount[aria-invalid='true']")) return false;
        note(demo, "w-note", "لم يُحوَّل أي مبلغ ولم يتغير رصيدك، فهذا عرض تجريبي.", "No money was transferred and your balance has not changed: this is a demo.");
        /* The line was the reason of a control that now works, so it may be hidden. Its words must not begin like a note that flow.js hides. */
        document.getElementById("w-note").hidden = false;
        document.getElementById("w-note").setAttribute("role", "status");
        /* The buttons below come into view too, so on a phone the guide button does not cover the line. */
        document.querySelector(".w-foot").scrollIntoView({ block: "nearest" });
      },
    },

    { from: ["S014", "S015"], on: "a.btn.main", to: "S016", run: (element, demo) => { nextRequest(demo); } },
    { from: "S014", on: "a.btn.tint", to: "S015", native: true },
    { from: "S015", on: "a.backbtn", to: "S014", native: true },
    /* The page's own link leaves out the frame, so the demo would not know where it is. */
    { from: "S015", on: "a.btn.soft", to: "S008" },
    { from: "S016", on: ".actions a.btn.main", to: "S017", native: true },
    { from: "S017", on: ".actions a.btn.line", to: "S016", native: true },
    { from: "S017", on: ".actions a.btn.main", to: "S018", native: true },
    { from: "S018", on: ".actions a.btn.line", to: "S017", native: true },
    { from: ["S017", "S018"], on: ".steps li:nth-child(1) a", to: "S016", native: true },
    { from: ["S016", "S018"], on: ".steps li:nth-child(2) a", to: "S017", native: true },
    { from: ["S016", "S017"], on: ".steps li:nth-child(3) a", to: "S018", native: true },
  ];

  /* ---------- factory ---------- */
  const factory = [
    { from: "F001", on: "#manufacturing-requests", to: "F002" },
    { from: "F001", on: "[aria-labelledby='requests-title'] .panel-heading button", to: "F002" },
    /* From the overview the request opens over the factory's list of requests. */
    {
      from: "F001", on: "#request-rows [data-view]", to: "F003",
      run: (element, demo) => {
        demo.save({ openRequest: element.closest("tr").dataset.key });
        demo.go("F002");
        return false;
      },
    },
    {
      from: "F002", on: "[data-view]", to: "F003", after: true,
      run: (element, demo) => { openDrawer(demo, element.closest("tr").dataset.key); return false; },
    },
    { from: "F003", on: ".drawer-x", when: () => !over, ...closeTo("F002", ["F001", "F002"]) },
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

  /* ====================================================================
     Every other control: panels, checked forms, sample files and new rows.
     Sample data only. Nothing is sent. Text is always set with textContent.
     ==================================================================== */
  const PANEL = "#souqak-panel[open]";
  const h = (tag, props = {}, ...children) => {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (name === "text") element.textContent = value;
      else if (name === "style") Object.assign(element.style, value);
      else if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
      else element.setAttribute(name, value);
    }
    element.append(...children.filter(Boolean));
    return element;
  };
  const SOFT = { minHeight: "44px", padding: "8px 16px", border: "1px solid #d1d5de", borderRadius: "8px", background: "#fff", color: "#161524", font: "inherit", cursor: "pointer" };
  const MAIN = { ...SOFT, background: "#7444a4", borderColor: "#7444a4", color: "#fff", fontWeight: "600" };
  const FIELD = { ...SOFT, width: "100%", boxSizing: "border-box", cursor: "auto" };
  const COLUMN = { display: "grid", gap: "12px" };
  const actions = (...buttons) => h("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px" } }, ...buttons);
  const button = (text, onclick, style = SOFT) => h("button", { type: "button", text, style, onclick });
  /* Typed words keep their own direction inside a sentence of the page. */
  const line = (text, typed) => h("p", { text, style: { margin: "0" } }, typed && h("bdi", { text: typed }));
  const plain = (element) => (element?.innerText || element?.textContent || "").replace(/\s+/g, " ").trim();
  const money = (demo, value) => demo.t(`${value} ر.س`, `SAR ${value}`);
  const digits = (text) => String(text).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  /* The first number in a text, in either language's digits and marks. The dot of "ر.س" is not a decimal point. */
  const number = (text) => Number(digits(text).replace(/[,٬]/g, "").replace("٫", ".").match(/\d+(\.\d+)?/)?.[0] ?? 0);
  const amount = (element) => number(plain(element));
  /* A request number reads from left to right in both languages. */
  const code = (id) => `\u2066#${id}\u2069`;
  /* Dates are kept as 2026-12-31 and written in the language of the page. */
  const today = () => new Date().toLocaleDateString("en-CA");
  const longDate = (demo, date) => new Date(date).toLocaleDateString(demo.t("ar-EG-u-nu-latn", "en-GB"), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  /* ---------- kept while the tab is open ---------- */
  const kept = (demo) => demo.read().biz || {};
  const keep = (demo, key, value) => demo.save({ biz: { ...kept(demo), [key]: value } });
  const add = (demo, key, item) => keep(demo, key, [...(kept(demo)[key] || []), item]);
  const mark = (demo, key, id, value) => keep(demo, key, { ...kept(demo)[key], [id]: value });
  /* What the pages keep themselves: the quote of S003 to S006 and the request of S016 to S018. */
  const QUOTE = "souqak-s003-quote", REQUEST = "souqak-s016-request";
  const stored = (key) => { try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; } };
  const drop = (key) => { try { sessionStorage.removeItem(key); } catch { /* nothing kept */ } };

  /* ---------- the panel: a modal dialog that Escape, a click beside it and Back close ---------- */
  let box = null, pushed = false, unwinding = false, later = null, opener = null;
  const panelOpen = () => Boolean(box?.open);
  const panel = (demo, title, ...content) => {
    if (unwinding) { later = () => panel(demo, title, ...content); return; }
    if (!box) {
      box = h("dialog", { id: "souqak-panel", "aria-labelledby": "souqak-panel-title", style: { width: "min(480px, calc(100vw - 24px))", maxHeight: "calc(100dvh - 24px)", padding: "0", border: "0", borderRadius: "16px", background: "#fff", color: "#161524", textAlign: "start", overflow: "auto" } });
      box.addEventListener("click", (event) => { if (event.target === box) box.close(); });
      box.addEventListener("keydown", (event) => event.stopPropagation());
      box.addEventListener("close", () => {
        if (pushed) { pushed = false; unwinding = true; history.back(); return; }
        opener?.isConnected && opener.focus({ preventScroll: true });
      });
      addEventListener("popstate", () => {
        if (unwinding) {
          unwinding = false;
          opener?.isConnected && opener.focus({ preventScroll: true });
          const next = later;
          later = null;
          next?.();
        } else if (pushed) { pushed = false; box.close(); }
      });
      /* Outside the body: on phones the drawer pages hide everything else that is in it. */
      box.style.fontFamily = getComputedStyle(document.body).fontFamily;
      document.documentElement.append(box);
    }
    const heading = h("h2", { id: "souqak-panel-title", tabindex: "-1", text: title, style: { margin: "0", fontSize: "20px" } });
    box.replaceChildren(h("div", { style: { ...COLUMN, padding: "20px" } },
      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" } }, heading, button(demo.t("إغلاق", "Close"), () => box.close())),
      ...content));
    if (!box.open) {
      opener = document.activeElement;
      box.showModal();
      history.pushState({ souqakPanel: true }, "");
      pushed = true;
    }
    heading.focus();
  };
  /* Closes the panel, then does what follows once the history is back where it was. */
  const shut = (next) => { later = next || null; box.close(); };

  /* A short line that says what just happened. */
  const say = (demo, ar, en) => {
    let region = document.getElementById("souqak-say");
    if (!region) {
      region = h("p", { id: "souqak-say", role: "status", style: { position: "fixed", insetInline: "12px", insetBlockEnd: "72px", margin: "0 auto", width: "fit-content", maxWidth: "calc(100% - 24px)", padding: "12px 16px", borderRadius: "10px", background: "#161524", color: "#fff", zIndex: "2147482000", boxSizing: "border-box", pointerEvents: "none" } });
      region.style.fontFamily = getComputedStyle(document.body).fontFamily;
      document.documentElement.append(region);
    }
    region.hidden = false;
    region.textContent = demo.t(ar, en);
    clearTimeout(say.timer);
    say.timer = setTimeout(() => { region.hidden = true; region.textContent = ""; }, 6000);
  };

  /* A form with its own checks. fields: { name, label, type, options, min, value, optional } */
  const form = (demo, title, fields, submit, done, intro) => {
    const made = fields.map((field) => {
      const id = `souqak-f-${field.name}`;
      const common = { id, name: field.name, style: field.type === "textarea" ? { ...FIELD, minHeight: "96px" } : FIELD, "aria-describedby": `${id}-error` };
      const input = field.type === "select"
        ? h("select", common, ...field.options.map((option) => h("option", { value: option, text: option })))
        : field.type === "textarea" ? h("textarea", common) : h("input", { ...common, type: field.type === "date" ? "date" : "text", ...(field.type === "number" ? { inputmode: "numeric" } : {}), autocomplete: "off" });
      if (field.value !== undefined) input.value = field.value;
      const error = h("p", { id: `${id}-error`, role: "alert", style: { margin: "0", color: "#b42318", fontSize: "13px" } });
      return { field, input, error, row: h("div", { style: { display: "grid", gap: "4px" } }, h("label", { for: id, text: field.label }), input, error) };
    });
    const check = ({ field, input }) => {
      const value = input.value.trim();
      if (!value) return field.optional ? "" : demo.t("هذا الحقل مطلوب.", "This field is required.");
      if (field.type === "number") {
        const number = Number(digits(value).replace(/,/g, ""));
        const min = field.min ?? 1;
        if (!Number.isFinite(number) || number < min) return demo.t(`اكتب رقمًا من ${min} فأكثر.`, `Enter a number of ${min} or more.`);
      }
      if (field.type === "date" && value < today()) return demo.t("اختر تاريخ اليوم أو بعده.", "Choose today or a later date.");
      return "";
    };
    const element = h("form", { novalidate: "", style: COLUMN }, ...made.map((item) => item.row),
      actions(h("button", { type: "submit", text: submit, style: MAIN }), button(demo.t("إلغاء", "Cancel"), () => box.close())));
    element.addEventListener("submit", (event) => {
      event.preventDefault();
      const wrong = made.filter((item) => {
        const text = check(item);
        item.error.textContent = text;
        item.input.setAttribute("aria-invalid", String(Boolean(text)));
        return text;
      });
      if (wrong.length) return wrong[0].input.focus();
      done(Object.fromEntries(made.map(({ field, input }) => [field.name, field.type === "number" ? digits(input.value.trim()).replace(/,/g, "") : input.value.trim()])));
    });
    panel(demo, title, intro && line(intro), element);
    made[0]?.input.focus();
  };

  /* Only ever a small text file that says it is a sample. */
  const sampleFile = (demo, name, lines) => {
    const text = ["SAMPLE - Souqak demo. Not real data. / عينة من عرض سوقك، ليست بيانات حقيقية.", "", ...lines].join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = h("a", { href: url, download: `sample-${name}.txt` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(demo, `نُزّل ملف نصي تجريبي: sample-${name}.txt`, `A sample text file was downloaded: sample-${name}.txt`);
  };
  const pairs = (list) => h("dl", { style: { display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr)", gap: "6px 12px", margin: "0" } },
    ...list.flatMap(([label, value]) => [h("dt", { text: label, style: { color: "#565d6d" } }), h("dd", { style: { margin: "0", fontWeight: "600", overflowWrap: "anywhere", whiteSpace: "pre-line" } }, h("bdi", { text: value }))]));
  const listOf = (items) => h("ul", { style: { margin: "0", paddingInlineStart: "20px", display: "grid", gap: "6px" } }, ...items.map((text) => h("li", {}, h("bdi", { text }))));
  const summary = (demo, title, name, list) => panel(demo, title,
    line(demo.t("ملخص تجريبي من أرقام هذه الصفحة.", "A sample summary of the figures on this page.")),
    pairs(list),
    actions(button(demo.t("تنزيل ملف تجريبي", "Download a sample file"), () => sampleFile(demo, name, list.map((row) => row.join(": "))), MAIN)));
  const choose = (demo, title, intro, choices) => panel(demo, title, line(intro),
    h("div", { style: COLUMN }, ...choices.map(([text, done]) => button(text, done))));

  /* ---------- table rows ---------- */
  const rowFacts = (row) => {
    const heads = [...row.closest("table").querySelectorAll("thead th")].map(plain);
    return [...row.cells].flatMap((cell, i) => {
      if (cell.querySelector("button")) return [];
      const named = cell.querySelector(".name");
      return [[cell.dataset.label || cell.dataset.l || heads[i], plain(named || cell) || "-"]];
    });
  };
  const rowId = (row) => plain(row.cells[0].querySelector("bdi, small bdi") || row.cells[0]);
  const bodyRows = () => [...document.querySelectorAll("main tbody tr")];
  /* A row can be hidden by the header search, the range filter or because it was removed. */
  const flag = (element, name, on) => {
    element.toggleAttribute(`data-souqak-${name}`, on);
    element.style.display = ["search", "range", "removed"].some((key) => element.hasAttribute(`data-souqak-${key}`)) ? "none" : "";
  };

  const STATES = {
    new: ["جديد", "New", "k-grey"], working: ["قيد التنفيذ", "In progress", "k-orange"],
    done: ["مكتمل", "Completed", ""], cancelled: ["ملغى", "Cancelled", ""],
  };
  const setBadge = (demo, row, text, tone) => {
    const badge = row.querySelector(".k-badge");
    if (badge) { badge.textContent = text; badge.className = `k-badge ${tone}`; }
  };
  const whyNot = (demo, reason) => line(demo.t("سبب الرفض: ", "Reason for rejecting: "), reason);
  const showOrder = (demo, id, change) => {
    const [ar, en, tone] = STATES[change.status];
    for (const row of bodyRows()) {
      if (row.cells[0] && rowId(row) === id && document.getElementById("rows")) {
        setBadge(demo, row, demo.t(ar, en), tone);
        row.dataset.souqakStatus = change.status;
      }
    }
    if (demo.frame !== "S011") return;
    const drawer = document.querySelector(".k-drawer");
    if (!drawer || plain(drawer.querySelector("#d-title bdi")) !== id) return;
    drawer.querySelector(".d-state").textContent = demo.t(ar, en);
    document.getElementById("souqak-reason")?.remove();
    if (change.reason) drawer.querySelector(".d-foot")?.before(h("div", { id: "souqak-reason" }, whyNot(demo, change.reason)));
  };
  const changeOrder = (demo, id, change) => {
    mark(demo, "orders", id, change);
    showOrder(demo, id, change);
  };
  const orderStatus = (demo, id) => {
    const names = Object.values(STATES).map(([ar, en]) => demo.t(ar, en));
    form(demo, demo.t(`تغيير حالة الطلب ${id}`, `Change the status of order ${id}`),
      [{ name: "status", label: demo.t("الحالة الجديدة", "New status"), type: "select", options: names }], demo.t("حفظ الحالة", "Save status"),
      (values) => {
        changeOrder(demo, id, { status: Object.keys(STATES)[names.indexOf(values.status)] });
        shut();
        say(demo, `تغيرت حالة الطلب ${id} في هذا العرض.`, `The status of order ${id} changed in this demo.`);
      });
  };
  const orderReject = (demo, id) => form(demo, demo.t(`رفض الطلب ${id}`, `Reject order ${id}`),
    [{ name: "reason", label: demo.t("سبب الرفض", "Reason for rejecting"), type: "textarea" }], demo.t("رفض الطلب", "Reject order"),
    (values) => {
      changeOrder(demo, id, { status: "cancelled", reason: values.reason });
      shut();
      say(demo, `رُفض الطلب ${id} في هذا العرض. لم يُرسل أي شيء.`, `Order ${id} was rejected in this demo. Nothing was sent.`);
    });

  /* ---------- supplier products ---------- */
  const stockState = (demo, count) => (count === 0 ? [demo.t("نفد من المخزون", "Out of stock"), "red", "out"] : count < 150 ? [demo.t("منخفض", "Low"), "k-orange", "low"] : [demo.t("متوفر", "In stock"), "", "ok"]);
  const pieces = (demo, count) => demo.t(`${count} قطعة`, `${count} pieces`);
  const setStock = (demo, row, count) => {
    const [text, tone, kind] = stockState(demo, count);
    const stock = row.cells[4].firstElementChild;
    stock.className = `stock-${kind}`;
    stock.textContent = pieces(demo, count);
    setBadge(demo, row, text, tone);
    row.dataset.souqakStatus = kind;
  };
  /* The buttons of a copied row are named after the row that was copied. */
  const relabel = (row, old, name) => {
    for (const item of row.querySelectorAll("button[aria-label]")) item.setAttribute("aria-label", item.getAttribute("aria-label").replace(old, () => name));
  };
  const productRow = (demo, product) => {
    const first = bodyRows().find((row) => !row.dataset.souqakNew);
    if (!first) return;
    const row = first.cloneNode(true);
    row.dataset.souqakNew = "1";
    row.removeAttribute("data-souqak-removed");
    row.style.display = "";
    row.hidden = false;
    relabel(row, plain(row.cells[0].querySelector(".name")), product.name);
    row.cells[0].querySelector(".name").textContent = product.name;
    row.cells[0].querySelector(".short").textContent = product.name;
    row.cells[0].querySelector("small bdi").textContent = `SKU: ${product.sku}`;
    row.cells[1].textContent = "-";
    row.cells[2].textContent = product.category;
    row.cells[3].textContent = money(demo, product.price);
    setStock(demo, row, Number(product.stock));
    row.cells[6].textContent = pieces(demo, product.minimum);
    first.parentElement.prepend(row);
  };
  const newProduct = (demo) => form(demo, demo.t("إضافة منتج", "Add a product"), [
    { name: "name", label: demo.t("اسم المنتج", "Product name") },
    { name: "sku", label: "SKU" },
    { name: "category", label: demo.t("الفئة", "Category"), type: "select", options: [demo.t("أجهزة الكمبيوتر", "Computers"), demo.t("الإلكترونيات", "Electronics"), demo.t("أجهزة منزلية", "Home appliances")] },
    { name: "price", label: demo.t("سعر الجملة (ر.س)", "Wholesale price (SAR)"), type: "number" },
    { name: "stock", label: demo.t("الكمية في المخزون", "Pieces in stock"), type: "number", min: 0 },
    { name: "minimum", label: demo.t("الحد الأدنى للطلب", "Minimum order"), type: "number" },
  ], demo.t("إضافة المنتج", "Add product"), (product) => {
    add(demo, "products", product);
    if (demo.frame !== "S009") return shut(() => demo.go("S009"));
    productRow(demo, product);
    shut();
    say(demo, "أُضيف المنتج إلى القائمة التجريبية.", "The product was added to the sample list.");
  });

  /* ---------- quotes sent in the demo ---------- */
  /* A sent quote is finished, so the next one starts empty. */
  const dropQuote = () => drop(QUOTE);
  /* Numbers only are kept, so that the list can write them in its own language. */
  const keepQuote = (demo) => {
    const state = stored(QUOTE);
    const quotes = kept(demo).quotes || [];
    add(demo, "quotes", {
      id: String(960001 + quotes.length), trader: state.trader ?? 2, total: amount(document.getElementById("t-total")), ends: document.getElementById("date").value.trim(),
      ship: state.ship ?? "15.00", delivery: state.delivery ?? "5", notes: state.notes ?? "", count: 9 + (state.added || []).length,
    });
  };
  /* The design's sample date has passed, so a new quote is valid for 30 days. The page keeps it like a typed one. */
  const freshDate = () => {
    const field = document.getElementById("date");
    if (!field || stored(QUOTE).date !== undefined) return;
    const [year, month, day] = new Date(Date.now() + 30 * 864e5).toLocaleDateString("en-CA").split("-");
    field.value = `${day} / ${month} / ${year}`;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  /* The typed date as the list writes its dates. What is no date stays as it was typed. */
  const typedDate = (demo, text) => {
    const [, day, month, year] = digits(text).match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/) || [];
    const date = `${year}-${month?.padStart(2, "0")}-${day?.padStart(2, "0")}`;
    return day && new Date(date).toJSON()?.startsWith(date) ? longDate(demo, date) : text || "-";
  };
  const traderName = (demo, i) => demo.t(`تاجر تجريبي ${i + 1}`, `Sample trader ${i + 1}`);
  const quoteFacts = (demo, quote) => [
    [demo.t("عدد الأصناف", "Product lines"), String(quote.count)],
    [demo.t("تكلفة الشحن", "Shipping cost"), money(demo, quote.ship)],
    [demo.t("مدة التسليم", "Delivery time"), { 5: demo.t("5 - 7 أيام", "5 to 7 days"), 10: demo.t("10 - 14 يوم", "10 to 14 days"), 30: demo.t("خلال 30 يوم", "Within 30 days") }[quote.delivery] || "-"],
    [demo.t("ملاحظات", "Notes"), quote.notes || "-"],
  ];
  const quoteRow = (demo, quote) => {
    const first = bodyRows().find((row) => !row.dataset.souqakNew);
    if (!first) return;
    const row = first.cloneNode(true);
    row.dataset.souqakNew = "1";
    row.dataset.souqakStatus = "waiting";
    row.dataset.souqakQuote = quote.id;
    row.hidden = false;
    row.style.display = "";
    relabel(row, plain(row.cells[0].querySelector("bdi")), `#${quote.id}`);
    row.cells[0].querySelector("bdi").textContent = `#${quote.id}`;
    const person = row.cells[1].querySelector(".k-person > span:last-child");
    person.replaceChildren(traderName(demo, quote.trader));
    row.cells[1].querySelector(".k-avatar").dataset.souqakFace = quote.trader % 6;
    row.cells[2].textContent = money(demo, quote.total.toLocaleString("en-US"));
    setBadge(demo, row, demo.t("بانتظار الرد", "Awaiting reply"), "k-orange");
    row.cells[4].textContent = longDate(demo, today());
    row.cells[5].replaceChildren(h("bdi", { text: typedDate(demo, quote.ends) }));
    first.parentElement.prepend(row);
  };

  /* ---------- manufacturing requests ---------- */
  /* The choices of S016 and S018 in the order of those pages. Only the choice is kept, so that the factory reads it in the
     language of its own page. */
  const CHOICES = {
    type: [["هودي (Hoodie)", "Hoodie"], ["قميص", "T-shirt"], ["كرسي", "Chair"]],
    size: [["XL", "XL"], ["L", "L"], ["M", "M"]],
    color: [["أسود", "Black"], ["أبيض", "White"], ["رمادي", "Grey"]],
    fabric: [["قطن تقيل (Heavy Cotton)", "Heavy cotton"], ["قطن خفيف", "Light cotton"], ["بوليستر", "Polyester"]],
    print: [["طباعة x DT", "DT x printing"], ["تطريز", "Embroidery"], ["بدون", "None"]],
    speed: { economy: ["اقتصادي (46 - 60 يوم)", "Economy (46 - 60 days)"], normal: ["عادي (31 - 45 يوم)", "Standard (31 - 45 days)"], fast: ["سريع (21 - 30 يوم)", "Express (21 - 30 days)"] },
    packaging: { none: ["بدون تغليف مخصص", "No custom packaging"], custom: ["تغليف مخصص", "Custom packaging"], basic: ["تغليف أساسي", "Basic packaging"] },
  };
  /* What is known about a request that was made in the demo: by a form of the factory, or by the supplier in S016 to S018. */
  const requestFacts = (demo, { product, trader, quantity, due, made, draft, files }) => {
    const name = demo.t("المنتج", "Product"), date = [demo.t("تاريخ الطلب", "Request date"), longDate(demo, made)];
    if (!draft) return { who: traderName(demo, trader), face: trader, product, quantity: number(quantity).toLocaleString("en-US"), spec: [demo.t("حسب الطلب", "As requested")], lines: [[name, product], [demo.t("مطلوب بحلول", "Wanted by"), longDate(demo, due)], date], files: [] };
    const chosen = (key, first = 0) => demo.t(...CHOICES[key][draft[key] ?? first]);
    const size = [demo.t("المقاس", "Size"), chosen("size")], color = [demo.t("اللون", "Colour"), chosen("color")];
    const typed = draft.quantity ?? "500";
    return {
      who: demo.t("مورد تجريبي", "Sample supplier"), face: 5, product: chosen("type"),
      quantity: number(typed) ? number(typed).toLocaleString("en-US") : typed || "-",
      spec: [size, color].map((pair) => pair.join(": ")),
      lines: [[name, chosen("type")], size, color, [demo.t("نوع القماش", "Fabric"), chosen("fabric")], [demo.t("الطباعة", "Printing"), chosen("print")],
        [demo.t("مدة التسليم", "Delivery time"), chosen("speed", "normal")], [demo.t("نوع التغليف", "Packaging type"), chosen("packaging", "custom")], date],
      notes: [draft.notes, draft.requirements].filter(Boolean).join("\n"),
      files: files.map((file) => file || demo.t("اسم الملف.pdf", "File name.pdf")),
    };
  };
  const madeRequest = (demo, id) => (kept(demo).requests || []).find((request) => request.id === id);
  const nextId = (demo) => String(900001 + (kept(demo).requests?.length || 0));

  /* The factory's list F002. */
  const requestRow = (demo, request) => {
    const first = document.querySelector("main tbody tr:not([data-souqak-new])");
    if (!first) return;
    const { who, face, product, quantity, spec } = requestFacts(demo, request);
    const row = first.cloneNode(true);
    row.dataset.souqakNew = "1";
    row.dataset.key = request.id;
    row.dataset.name = `${who} ${request.id} ${product}`;
    /* The page's months are those of its own samples, so a new request is only in "All periods". */
    row.dataset.tags = JSON.stringify({ status: "new", item: 0, month: 0 });
    row.hidden = false;
    row.style.display = "";
    const cell = (name) => row.querySelector(name);
    cell("[data-souqak-sent]")?.remove();
    cell(".c-no bdi").textContent = `#${request.id}`;
    cell(".c-who .pic").dataset.souqakFace = face;
    cell(".c-who .who > span:last-child").replaceChildren(who);
    /* The picture is the sample product's. */
    cell(".c-item .pic").remove();
    cell(".c-item .who > span:last-child").replaceChildren(h("bdi", { text: product }));
    cell(".c-spec .spec").replaceChildren(...spec.map((text) => h("span", { text })));
    const pill = cell(".c-state .pill");
    pill.className = "pill pill-new";
    pill.textContent = demo.t("جديد", "New");
    cell(".c-qty bdi").textContent = quantity;
    cell(".c-date span").textContent = longDate(demo, request.made);
    relabel(row, `#${first.dataset.key}`, `#${request.id}`);
    first.parentElement.prepend(row);
  };
  /* ---------- the factory's overview F001 ---------- */
  /* The gallery's page is a reduced one. Its content is drawn here as in the design. The page's policy (CSP) allows no style
     tag, so the rules go into a sheet made here. They reach only into #factory-home, never into the header or the menu. */
  const HOME = `
    .intro:has(+ #factory-home) h1 { font-size: 18px; font-weight: 600; line-height: 28px; }
    #factory-home { color: #1f242e; font-size: 14px; line-height: 20px; }
    #factory-home :is(.panel, .metrics > div) { border-color: #f1f3f7; border-radius: 16px; }
    #factory-home h2 { font-size: 16px; font-weight: 600; line-height: 24px; }
    #factory-home .mark { inline-size: 48px; block-size: 48px; border-radius: 50%; color: #7444a4; background: rgb(116 68 164 / 5%); }
    #factory-home .metrics > div { min-block-size: 82px; padding: 15px; padding-inline-start: 71px; }
    #factory-home .metrics .mark { inset-block-start: 16px; inset-inline-start: 15px; }
    #factory-home dt { color: #686e7d; font-size: 12px; line-height: 16px; }
    #factory-home dd { margin-block-start: 2px; color: #966c04; font-size: 20px; font-weight: 600; line-height: 32px; }
    #factory-home .metrics > :nth-child(3) dd { color: #1f242e; }
    #factory-home .quick h2 { margin-block-end: 12px; font-size: 18px; }
    #factory-home .actions button { gap: 12px; border: 0; border-radius: 12px; color: #1f242e; background: #f9fafc; font-weight: 500; }
    #factory-home .panel-heading button { display: flex; align-items: center; gap: 8px; padding: 0 12px; border: 0; color: #4a32e3; background: none; font-weight: 500; }
    #factory-home .revenue .panel-heading button { border: 1px solid #8d93a2; border-radius: 8px; color: #686e7d; font-weight: 400; }
    #factory-home button:hover { background: rgb(116 68 164 / 8%); }
    #factory-home :is(table, small) { font-size: 12px; line-height: 16px; }
    #factory-home small { color: #686e7d; }
    #factory-home thead { color: #686e7d; background: #f9fafc; }
    #factory-home thead th { block-size: 44px; padding: 0 16px; font-size: 14px; font-weight: 400; }
    #factory-home tbody :is(th, td) { block-size: 56px; padding: 6px 16px; }
    #factory-home tbody tr { border-color: #f1f3f7; }
    #factory-home tbody th { font-size: 14px; font-weight: 600; }
    #factory-home thead .c-no { inline-size: 12.7%; }
    #factory-home thead .c-who { inline-size: 21.7%; }
    #factory-home thead .c-spec { inline-size: 17.9%; }
    #factory-home thead .c-qty { inline-size: 11.8%; }
    #factory-home thead .c-state { inline-size: 14.2%; }
    #factory-home thead .c-date { inline-size: 13%; }
    #factory-home #product-rows thead th { block-size: 32px; }
    #factory-home #product-rows tbody :is(th, td) { block-size: 64px; font-size: 14px; }
    #factory-home #product-rows tbody th { font-size: 12px; font-weight: 400; }
    #factory-home thead .c-item { inline-size: 36.8%; }
    #factory-home thead .c-count { inline-size: 25.1%; }
    #factory-home .who { display: flex; align-items: center; gap: 8px; text-align: start; }
    #factory-home .who > :last-child, #factory-home .c-spec > span { display: grid; gap: 2px; min-inline-size: 0; }
    #factory-home .pic { flex: none; inline-size: 48px; block-size: 48px; border-radius: 5px; background: #d1d5de; }
    #factory-home .pic.round { inline-size: 32px; block-size: 32px; border-radius: 50%; }
    #factory-home .pill { display: inline-block; padding: 7px 15px; border: 1px solid #abf0c6; border-radius: 16px; color: #0c7a47; background: #ecfdf3; white-space: nowrap; }
    #factory-home .pill-new { border-color: #dfe4ea; color: #5f6a7b; background: #f8fafc; }
    #factory-home .pill-busy { color: #b8450c; }
    #factory-home .acts, #factory-home .rise { display: flex; align-items: center; gap: 8px; }
    #factory-home .rise { color: #0c7a47; font-size: 12px; }
    #factory-home .act { display: grid; place-items: center; min-inline-size: 28px; min-block-size: 28px; padding: 0; border: 1px solid #8d93a2; border-radius: 8px; color: #7444a4; background: #fff; }
    #factory-home .dots { color: #1f242e; }
    #factory-home .dots path { stroke-width: 2.5; }
    #factory-home .notice-list li { display: flex; align-items: center; gap: 8px; padding: 11px; border: 1px solid #e9ebf0; border-radius: 12px; background: none; }
    #factory-home .notice-list .mark { inline-size: 40px; block-size: 40px; }
    #factory-home .notice-list strong { font-weight: 500; }
    #factory-home .notice-list li > :last-child { flex: none; margin-inline-start: auto; align-self: end; font-size: 11px; }
    #factory-home .chart { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; margin: 16px 20px 4px; color: #4e5663; font-size: 12px; line-height: 16px; }
    #factory-home .levels { display: grid; align-content: space-between; margin-block: -8px; }
    #factory-home .line { position: relative; block-size: 242px; }
    #factory-home .line > svg { position: absolute; inline-size: 100%; block-size: 100%; }
    #factory-home .days { grid-column: 2; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; text-align: center; }
    #factory-home .point { position: absolute; inset-block-end: 0; border-inline-start: 1px dashed #b9bfca; }
    #factory-home .point i { position: absolute; inset-block-start: -10px; inset-inline-start: -10px; box-sizing: border-box; inline-size: 20px; block-size: 20px; border: 5px solid #fff; border-radius: 50%; background: #7444a4; box-shadow: 0 1px 6px rgb(31 36 46 / 25%); }
    #factory-home .point b { position: absolute; inset-block-end: calc(100% + 16px); padding: 7px 11px; border: 1px solid #e9ebf0; border-radius: 8px; color: #1f242e; background: #fff; box-shadow: 0 4px 12px rgb(31 36 46 / 10%); font-size: 14px; font-weight: 500; line-height: 20px; white-space: nowrap; transform: translateX(-50%); }
    @media (max-width: 800px) {
      #factory-home .metrics > :last-child { grid-column: 1 / -1; }
      #factory-home :is(table, tbody, tr) { display: grid; }
      #factory-home thead { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
      #factory-home tbody { gap: 12px; padding: 12px; }
      #factory-home tbody tr, #factory-home tbody tr:last-child { gap: 4px; padding: 11px 15px; border: 1px solid #e9ebf0; border-radius: 12px; }
      #factory-home tbody :is(th, td), #factory-home #product-rows tbody :is(th, td) { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; inline-size: auto; block-size: auto; min-block-size: 32px; padding: 0; }
      #factory-home tbody [data-l]::before { content: attr(data-l); flex: none; color: #686e7d; font-size: 12px; font-weight: 400; }
      #factory-home .act { min-inline-size: 44px; min-block-size: 44px; }
    }`;
  const draw = (tag, props, ...children) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(props)) element.setAttribute(name, value);
    element.append(...children);
    return element;
  };
  /* Lucide shapes (ISC licence), like the icons of F002. */
  const ICONS = {
    eye: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    dots: "M12 4.500v1M12 11.500v1M12 18.500v1", left: "m15 18-6-6 6-6", right: "m9 18 6-6-6-6", down: "m6 9 6 6 6-6", rise: "M16 7h6v6M22 7l-8.500 8.500-5-5L2 17",
    calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2",
    file: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l6 6v12a2 2 0 0 1-2 2zM14 2v6h6M16 13H8M16 17H8",
    box: "M11 21.730a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.730l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.730zM12 22V12M3.290 7 12 12l8.710-5",
    check: "M20 6 9 17l-5-5",
  };
  const icon = (name, size = 18) => draw("svg", { viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, draw("path", { d: ICONS[name] }));

  /* The requests of the factory's list F002, in its order. Both pages write them the same way. */
  const REQUESTS = [
    ["847392", 0, ["نجران", "Najran"], ["كحلي", "Navy"], "24,500", "new", ["15 نوفمبر 2024", "15 November 2024"]],
    ["958673", 1, ["حائل", "Hail"], ["رمادي", "Grey"], "350", "busy", ["18 نوفمبر 2024", "18 November 2024"]],
    ["957382", 2, ["تبوك", "Tabuk"], ["أحمر", "Red"], "200", "done", ["27 أكتوبر 2024", "27 October 2024"]],
    ["295873", 3, ["المدينة المنورة", "Madinah"], ["أبيض", "White"], "180", "done", ["03 ديسمبر 2024", "03 December 2024"]],
    ["104958", 1, ["مكة المكرمة", "Makkah"], ["أخضر", "Green"], "320", "busy", ["18 نوفمبر 2024", "18 November 2024"]],
    ["385769", 4, ["القصيم", "Qassim"], ["أسود", "Black"], "270", "stop", ["22 ديسمبر 2024", "22 December 2024"]],
    ["284759", 3, ["المنطقة الشرقية", "Eastern Province"], ["أزرق", "Blue"], "270", "done", ["03 ديسمبر 2024", "03 December 2024"]],
  ];
  const PILLS = { new: ["new", STATES.new], busy: ["busy", STATES.working], done: ["on", STATES.done], stop: ["on", STATES.cancelled] };
  const stateOf = (row) => JSON.parse(row.dataset.tags).status;
  const PRODUCTS = [
    [["لوحة مفاتيح ميكانيكية للألعاب HyperX", "HyperX mechanical gaming keyboard"], "sw-987654", 8, 220],
    [["سماعة رأس للألعاب SteelSeries Arctis 7", "SteelSeries Arctis 7 gaming headset"], "sw-654321", 4, 230],
    [["محرك أقراص الحالة الصلبة Samsung 970 EVO Plus 1TB", "Samsung 970 EVO Plus 1TB solid state drive"], "sw-445566", 5, 320],
    [["معالج Intel Core i9-10900K", "Intel Core i9-10900K processor"], "sw-778899", 3, 440],
  ];
  const REQUEST_COLUMNS = [["c-no", "رقم الطلب", "Request no."], ["c-who", "التاجر", "Trader"], ["c-spec", "المواصفات", "Specifications"], ["c-qty", "الكمية", "Quantity"], ["c-state", "الحالة", "Status"], ["c-date", "تاريخ الطلب", "Request date"], ["c-act", "الإجراءات", "Actions"]];
  const PRODUCT_COLUMNS = [["c-item", "المنتج", "Product"], ["c-count", "عدد الطلبات", "Requests"], ["c-count", "القطع المطلوبة", "Pieces requested"], ["c-rise", "الإيرادات", "Revenue"]];
  /* The line goes through these turning points: part of the width, and riyals. The marked one is the fourth. */
  const REVENUE = [
    { name: ["آخر 30 يوم", "Last 30 days"], points: [[0, 590], [0.08, 645], [0.14, 630], [0.247, 680], [0.35, 660], [0.446, 770], [0.56, 735], [0.684, 870], [0.866, 617], [1, 965]] },
    { name: ["الثلاثون يومًا السابقة", "Previous 30 days"], points: [[0, 560], [0.09, 610], [0.16, 585], [0.247, 640], [0.36, 600], [0.47, 700], [0.6, 655], [0.72, 780], [0.88, 640], [1, 720]] },
  ];

  /* The roles stay when the rows become cards on phones. */
  const homeRow = (demo, columns, cells, props = {}) => h("tr", { role: "row", ...props }, ...cells.map((content, i) =>
    h(i ? "td" : "th", { role: i ? "cell" : "rowheader", class: columns[i][0], "data-l": demo.t(columns[i][1], columns[i][2]) }, ...[].concat(content))));
  const homeTable = (demo, title, columns, rows) => h("table", { role: "table", "aria-labelledby": title },
    h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, ...columns.map(([name, ar, en]) => h("th", { role: "columnheader", scope: "col", class: name, text: demo.t(ar, en) })))),
    h("tbody", { role: "rowgroup" }, ...rows));
  const withPicture = (picture, first, second) => h("span", { class: "who" }, picture, h("span", {}, h("bdi", { text: first }), second && h("small", {}, h("bdi", { text: second }))));
  const requestCells = (demo, { id, face, who, city, spec, quantity, status, date }) => {
    const [tone, [ar, en]] = PILLS[status];
    const act = (name, label, props) => { const made = h("button", { type: "button", class: `act ${name}`, "aria-label": label, ...props }); made.append(icon(name)); return made; };
    return homeRow(demo, REQUEST_COLUMNS, [
      h("bdi", { text: `#${id}` }),
      withPicture(h("span", { class: "pic round", "data-souqak-face": face }), who, city),
      h("span", {}, ...spec.map((text) => h("bdi", { text }))),
      h("bdi", { text: quantity }),
      h("span", { class: `pill pill-${tone}`, text: demo.t(ar, en) }),
      h("span", { text: date }),
      h("span", { class: "acts" }, act("eye", demo.t(`عرض تفاصيل الطلب #${id}`, `View request #${id}`), { "data-view": "" }), act("dots", demo.t(`المزيد للطلب #${id}`, `More for request #${id}`))),
    ], { "data-key": id, "data-tags": JSON.stringify({ status }) });
  };
  /* A request made in the demo stands first, as in F002. */
  const overviewRow = (demo, request) => {
    const { product, spec, ...facts } = requestFacts(demo, request);
    document.querySelector("#request-rows tbody")?.prepend(requestCells(demo, { ...facts, id: request.id, spec: [product, spec.join(" · ")], status: "new", date: longDate(demo, request.made) }));
  };
  const drawRevenue = (demo, { name, points }) => {
    const heading = document.querySelector("[aria-labelledby='revenue-title'] .panel-heading");
    const values = points.map(([, value]) => value), [x, marked] = points[3], price = money(demo, `${marked}.00`), period = demo.t(...name);
    const y = (value) => (1000 - value) / 5;
    const curve = points.slice(1).reduce((path, [right, value], i) => {
      const left = points[i][0], half = (left + right) * 50;
      return `${path}C${half} ${y(points[i][1])} ${half} ${y(value)} ${right * 100} ${y(value)}`;
    }, `M0 ${y(values[0])}`);
    heading.querySelector("button").replaceChildren(icon("calendar"), h("span", { text: period }), icon("down", 16));
    document.querySelector("#factory-home .chart")?.remove();
    heading.after(h("div", { class: "chart", dir: "ltr", role: "img", "aria-label": demo.t(
      `رسم خطي للإيرادات، ${period}: أدنى قيمة ${Math.min(...values)} وأعلى قيمة ${Math.max(...values)}، والقيمة المحددة ${price}.`,
      `Line chart of revenue, ${period.toLowerCase()}: lowest ${Math.min(...values)}, highest ${Math.max(...values)}, marked value ${price}.`) },
    h("div", { class: "levels" }, ...["1,000", "900", "800", "700", "600", "500"].map((text) => h("span", { text }))),
    h("div", { class: "line" },
      draw("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none" },
        draw("defs", {}, draw("linearGradient", { id: "souqak-fade", x1: 0, y1: 0, x2: 0, y2: 1 }, draw("stop", { offset: 0, "stop-color": "#7444a4", "stop-opacity": ".24" }), draw("stop", { offset: 1, "stop-color": "#7444a4", "stop-opacity": 0 }))),
        draw("path", { d: [0, 20, 40, 60, 80, 100].map((level) => `M0 ${level}H100`).join(""), stroke: "#e1e5ec", "stroke-dasharray": "6 6", "vector-effect": "non-scaling-stroke" }),
        draw("path", { d: `${curve}V100H0Z`, fill: "url(#souqak-fade)" }),
        draw("path", { d: curve, fill: "none", stroke: "#7444a4", "stroke-width": 2, "vector-effect": "non-scaling-stroke" })),
      h("span", { class: "point", style: { left: `${x * 100}%`, top: `${y(marked)}%` } }, h("b", { dir: demo.t("rtl", "ltr"), text: price }), h("i"))),
    h("div", { class: "days" }, ...Array.from({ length: 15 }, (_, i) => h("span", { text: String(2 * i + 2) })))));
  };
  const drawHome = (demo) => {
    const home = document.querySelector("main .content");
    if (!home) return;
    home.id = "factory-home";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HOME);
    document.adoptedStyleSheets.push(sheet);
    /* New is the figure of F002, and the total is the sum of the other three. */
    home.querySelectorAll("#metrics dd").forEach((item, i) => { item.textContent = ["320", "173", "124", "23", "128,750"][i]; });
    for (const more of home.querySelectorAll("[data-copy='all']")) more.append(icon(demo.t("left", "right"), 16));
    document.getElementById("request-rows").replaceChildren(homeTable(demo, "requests-title", REQUEST_COLUMNS, REQUESTS.map(([id, face, city, colour, quantity, status, date]) => requestCells(demo, {
      id, face, who: traderName(demo, face), city: demo.t(...city), quantity, status, date: demo.t(...date),
      spec: [demo.t("المقاسات: S/M/L/XL", "Sizes: S/M/L/XL"), demo.t(`اللون: ${colour[0]}`, `Colour: ${colour[1]}`)],
    }))));
    document.getElementById("product-rows").replaceChildren(homeTable(demo, "products-title", PRODUCT_COLUMNS, PRODUCTS.map(([name, sku, count, wanted]) => {
      const rise = h("span", { class: "rise" }, h("bdi", { text: "+32%" }));
      rise.prepend(icon("rise"));
      return homeRow(demo, PRODUCT_COLUMNS, [withPicture(h("span", { class: "pic" }), demo.t(...name), `SKU: ${sku}`), h("span", { text: demo.t(`${count} طلبات`, `${count} requests`) }), h("span", { text: pieces(demo, wanted) }), rise]);
    })));
    document.getElementById("notices").replaceChildren(...[
      ["file", `طلب تصنيع جديد من ${traderName(demo, 0)}`, `New manufacturing request from ${traderName(demo, 0)}`, "24,500 قطعة باللون الكحلي بانتظار مراجعتك", "24,500 navy pieces are waiting for your review"],
      ["box", "بدأ تصنيع الطلب #958673", "Production of request #958673 has started", "تم تجهيز الخامات وبدء مرحلة الإنتاج اليوم", "The materials are ready and production started today"],
      ["check", "عرض سعر جديد جاهز", "A new quote is ready", "عرض السعر للطلب #847392 جاهز للإرسال", "The quote for request #847392 is ready to send"],
      ["rise", "ضغط التصنيع هذا الأسبوع", "Production load this week", "طلبات الهوديز ارتفعت بنسبة 28% مقارنة بالأسبوع الماضي", "Hoodie requests are up 28% on last week"],
    ].map(([name, ar, en, arMore, enMore]) => {
      const mark = h("span", { class: "mark", "aria-hidden": "true" });
      mark.append(icon(name));
      return h("li", {}, mark, h("div", {}, h("strong", { text: demo.t(ar, en) }), h("small", { text: demo.t(arMore, enMore) })), h("small", { text: demo.t("منذ 5 دقائق", "5 minutes ago") }));
    }));
    for (const old of home.querySelectorAll(".plot, .plot-days, [data-copy='chartNote']")) old.remove();
    drawRevenue(demo, REVENUE[0]);
  };

  const sentLine = (demo, price) => h("small", { "data-souqak-sent": "1", text: demo.t(`أُرسل عرض: ${price} ر.س للقطعة`, `Quote sent: SAR ${price} per piece`), style: { display: "block", color: "#21764b", fontWeight: "600" } });
  /* What was done with a request shows in the factory's list and on its overview. */
  const showRequests = (demo) => {
    const { sent = {}, refused = {} } = kept(demo);
    for (const row of document.querySelectorAll("main tr[data-key]")) {
      const id = row.dataset.key;
      row.querySelector("[data-souqak-sent]")?.remove();
      if (sent[id]) row.querySelector(".c-no").append(sentLine(demo, sent[id]));
      if (!refused[id]) continue;
      const pill = row.querySelector(".pill");
      pill.className = "pill pill-on";
      pill.textContent = demo.t("ملغى", "Cancelled");
      row.dataset.tags = JSON.stringify({ ...JSON.parse(row.dataset.tags), status: "stop" });
    }
    /* The list may be filtered by status. */
    window.Lists?.apply();
  };
  const drawerId = () => plain(document.querySelector(".drawer header p bdi")).replace("#", "");
  const showDrawer = (demo) => {
    const drawer = document.querySelector(".drawer");
    if (!drawer) return;
    document.getElementById("souqak-thread")?.remove();
    const id = drawerId();
    const reason = kept(demo).refused?.[id];
    const price = kept(demo).sent?.[id];
    const sent = kept(demo).messages?.[id] || [];
    if (reason) {
      const badge = drawer.querySelector(".badge");
      badge.className = "badge badge-stop";
      badge.textContent = demo.t("ملغى", "Cancelled");
      document.getElementById("refuse")?.remove();
    }
    if (!reason && !price && !sent.length) return;
    drawer.querySelector("footer").before(h("div", { id: "souqak-thread", style: { ...COLUMN, marginBlockEnd: "16px" } },
      reason && whyNot(demo, reason),
      price && sentLine(demo, price),
      sent.length ? h("h3", { text: demo.t("رسائلك في هذا العرض", "Your messages in this demo") }) : null,
      sent.length ? listOf(sent) : null));
  };
  /* The page fills its drawer from its own samples. Any other request shows only what is known about it. */
  const ownFacts = (demo, { who, quantity, lines, notes, files }) => {
    const drawer = document.querySelector(".drawer");
    const [store, kind] = drawer.querySelectorAll(".maker h3, .maker h3 + p");
    store.firstChild.textContent = who;
    kind.remove();
    drawer.querySelector(".maker-l").remove();
    drawer.querySelector(".lines").replaceChildren(...lines.map(([label, value]) => h("div", {}, h("dt", { text: label }), h("dd", {}, h("bdi", { text: value })))));
    const [least, total, note] = drawer.querySelectorAll(".facts-2 dd");
    least.textContent = demo.t("10 قطع", "10 pieces");
    total.textContent = number(quantity) ? pieces(demo, quantity) : quantity;
    if (notes) { note.textContent = notes; note.dir = "auto"; note.style.whiteSpace = "pre-line"; } else note.parentElement.remove();
    const list = drawer.querySelector(".files"), title = drawer.querySelector(".files-h h3"), sample = list.firstElementChild;
    title.textContent = demo.t(`الملفات المرفقة (${files.length})`, `Attached files (${files.length})`);
    list.hidden = !files.length;
    list.replaceChildren(...files.map((name) => {
      const item = sample.cloneNode(true);
      item.querySelector(".pdf b").textContent = name.split(".").at(-1).toUpperCase();
      item.querySelector(".file-t b").replaceChildren(h("bdi", { text: name }));
      item.querySelector(".file-t > span").textContent = demo.t("ملف تجريبي", "Sample file");
      item.querySelector("button").setAttribute("aria-label", demo.t(`تنزيل ${name}`, `Download ${name}`));
      return item;
    }));
  };
  const requestReject = (demo, id) => form(demo, demo.t(`رفض الطلب ${code(id)}`, `Reject request ${code(id)}`),
    [{ name: "reason", label: demo.t("سبب الرفض", "Reason for rejecting"), type: "textarea" }], demo.t("رفض الطلب", "Reject request"),
    (values) => {
      mark(demo, "refused", id, values.reason);
      showRequests(demo);
      showDrawer(demo);
      shut();
      say(demo, `رُفض الطلب ${code(id)} في هذا العرض. لم يُرسل أي شيء.`, `Request ${code(id)} was rejected in this demo. Nothing was sent.`);
    });
  const quoteFor = (demo, ids, fixed) => form(demo, demo.t("إنشاء عرض سعر", "Create a quote"), [
    { name: "request", label: demo.t("رقم الطلب", "Request number"), type: "select", options: fixed ? [fixed] : ids },
    { name: "price", label: demo.t("سعر القطعة (ر.س)", "Price per piece (SAR)"), type: "number" },
    { name: "days", label: demo.t("مدة التسليم بالأيام", "Delivery in days"), type: "number" },
    { name: "until", label: demo.t("العرض صالح حتى", "Quote valid until"), type: "date" },
  ], demo.t("إرسال العرض", "Send quote"), (values) => {
    mark(demo, "sent", values.request, values.price);
    showRequests(demo);
    showDrawer(demo);
    shut();
    say(demo, "حُفظ العرض في هذا العرض التجريبي. لم يُرسل أي شيء.", "The quote is saved in this demo. Nothing was sent.");
  });
  const messageFor = (demo, id) => form(demo, demo.t("مراسلة التاجر", "Message the trader"),
    [{ name: "text", label: demo.t("رسالتك", "Your message"), type: "textarea" }], demo.t("إرسال الرسالة", "Send message"), (values) => {
      mark(demo, "messages", id, [...(kept(demo).messages?.[id] || []), values.text]);
      showDrawer(demo);
      shut();
      say(demo, "أُضيفت رسالتك إلى الطلب. هذا عرض تجريبي ولم تُرسل.", "Your message was added to the request. This is a demo, so it was not sent.");
    });
  const newRequest = (demo) => {
    const traders = [0, 1, 2, 3, 4].map((i) => traderName(demo, i));
    form(demo, demo.t("طلب تصنيع جديد", "New manufacturing request"), [
      { name: "trader", label: demo.t("التاجر", "Trader"), type: "select", options: traders },
      { name: "product", label: demo.t("المنتج المطلوب", "Product wanted") },
      { name: "quantity", label: demo.t("الكمية (10 قطع على الأقل)", "Quantity (10 pieces or more)"), type: "number", min: 10 },
      { name: "due", label: demo.t("تاريخ التسليم المطلوب", "Wanted by"), type: "date" },
    ], demo.t("إضافة الطلب", "Add request"), (values) => {
      const request = { ...values, trader: traders.indexOf(values.trader), id: nextId(demo), made: today() };
      add(demo, "requests", request);
      if (demo.frame !== "F002") return shut(() => demo.go("F002"));
      requestRow(demo, request);
      shut();
      say(demo, "أُضيف الطلب إلى القائمة التجريبية.", "The request was added to the sample list.");
    });
  };

  /* The last step of S016 to S018 brings the request to the factory. Finished again, it is still the same request. */
  const finishRequest = (demo) => {
    const draft = stored(REQUEST);
    const id = kept(demo).finished || nextId(demo);
    const files = [...Array(2 - (draft.removed?.length || 0)).fill(""), ...(kept(demo).files || [])];
    const request = { id, made: today(), draft, files };
    keep(demo, "requests", [...(kept(demo).requests || []).filter((item) => item.id !== id), request]);
    keep(demo, "finished", id);
    const facts = requestFacts(demo, request);
    panel(demo, demo.t("اكتمل طلب التصنيع", "Manufacturing request complete"),
      line(demo.t("الطلب الآن في قائمة المصنع التجريبية. لم يُرسل أي شيء إلى مصنع حقيقي.", "The request is now in the factory's sample list. Nothing was sent to a real factory.")),
      pairs([[demo.t("رقم الطلب", "Request number"), `#${id}`], ...facts.lines, [demo.t("الكمية المطلوبة", "Quantity needed"), facts.quantity],
        [demo.t("الملفات المرفقة", "Attached files"), facts.files.join("\n") || "-"], [demo.t("ملاحظات", "Notes"), facts.notes || "-"]]),
      actions(button(demo.t("عرض قائمة المصنع", "Open the factory's list"), () => shut(() => demo.go("F002")), MAIN),
        button(demo.t("العودة إلى المصانع", "Back to factories"), () => shut(() => demo.go("S014")))));
  };
  /* The next request starts empty and leaves the finished one as it is. */
  const nextRequest = (demo) => {
    if (!kept(demo).finished) return;
    drop(REQUEST);
    demo.save({ biz: { ...kept(demo), finished: null, picture: null, files: [] } });
  };

  /* The page's own drawer, filled in with the request that was chosen. */
  const openDrawer = (demo, id, back = 1) => {
    overList(demo, back === 1 ? "F002" : "F001", "F003", ".shade", ".drawer-x", back);
    const title = document.querySelector(".drawer header p bdi");
    if (!title) return;
    title.textContent = `#${id}`;
    const request = madeRequest(demo, id);
    if (request) ownFacts(demo, requestFacts(demo, request));
    showDrawer(demo);
    clearGuide(".drawer footer");
  };
  /* A request of the overview opens over the factory's list, from its row there. */
  const openAsked = (demo) => {
    const { openRequest } = demo.read();
    if (!openRequest) return;
    demo.save({ openRequest: null });
    const row = document.querySelector(`tr[data-key="${CSS.escape(openRequest)}"]`);
    if (!row) return;
    row.querySelector("[data-view]").click();
    openDrawer(demo, openRequest, 2);
  };

  /* ---------- investor quote requests ---------- */
  const showAsks = (demo) => {
    const asks = kept(demo).asks || [];
    const shops = document.getElementById("shops");
    document.getElementById("souqak-mine")?.remove();
    if (!shops || !asks.length) return;
    shops.before(h("section", { id: "souqak-mine", "aria-labelledby": "souqak-mine-title", style: { ...COLUMN, padding: "16px", border: "1px solid #e4e6ec", borderRadius: "12px", background: "#fff", marginBlockEnd: "16px" } },
      h("h2", { id: "souqak-mine-title", text: demo.t("طلبات عروض السعر الخاصة بي", "My quote requests"), style: { margin: "0", fontSize: "18px" } }),
      listOf(asks.map((ask) => `${ask.store}: ${ask.product} × ${ask.quantity}`))));
  };

  /* ---------- menu entries that have no screen ---------- */
  const section = (element, demo) => {
    const title = plain(element).replace(/\s*\d+$/, "");
    panel(demo, title, line(demo.t("هذا القسم غير مشمول في العرض التجريبي.", "This section is not part of the demo.")));
    return false;
  };
  const opens = (from, on, run, more = {}) => ({ from, on, see: PANEL, run: (element, demo) => { run(element, demo); return false; }, ...more });
  const sectionItem = (from, not, names) => opens(from, ".vf-side .vf-menu li", section, { not, setup: PHONE_MENU, text: new RegExp(`^(${names})(\\s?\\d+)?$`) });
  const sections = [
    sectionItem("*Supplier", COVERED, "الفئات والسمات|Categories and attributes"),
    sectionItem("*Supplier", COVERED, "العملاء|Customers"),
    sectionItem("*Supplier", COVERED, "إعدادات المتجر|Store settings"),
    ...["المنتجات|Products", "عروض الاسعار|Quotes", "الرسائل|Messages", "المحفظة|Wallet", "المصانع|Factories", "استكشف المتاجر|Explore stores", "العملاء|Customers", "إعدادات المتجر|Store settings"].map((names) => sectionItem("F002", [], names)),
    ...["الطلبات|Orders", "المنتجات|Products", "عروض الاسعار|Quotes", "المحفظة|Wallet", "المصانع|Factories", "العملاء|Customers", "إعدادات المتجر|Store settings"].map((names) => sectionItem("*Investor", [...COVERED, "I005"], names)),
    ...["الطلبات|Orders", "المنتجات|Products", "المصانع|Factories", "المنتجات الرقمية|Digital products", "الفئات والسمات|Categories and attributes", "العملاء|Customers", "المحفظة|Wallet", "شراء من متاجر اخرى|Buy from other stores", "إعدادات المتجر|Store settings"].map((names) => sectionItem("I005", [], names)),
    opens("F001", "#side-menu button", section, { setup: PHONE_MENU, text: ["المنتجات", "Products", "عروض الأسعار", "Quotes", "الرسائل", "Messages", "المحفظة", "Wallet", "المصانع", "Factories", "استكشف المتاجر", "Explore stores", "العملاء", "Customers", "إعدادات المتجر", "Store settings"] }),
  ];

  /* ---------- header ---------- */
  const notices = (element, demo) => {
    const area = demo.frames[demo.frame].area;
    const list = {
      Supplier: [[["طلب عرض سعر جديد من تاجر تجريبي", "A sample trader asked for a new quote"], "S002"], [["مخزون منتج تجريبي منخفض", "A sample product is running low"], "S009"], [["رسالة تجريبية جديدة", "A new sample message"], "S008"]],
      Factory: [[["طلب تصنيع تجريبي جديد", "A new sample manufacturing request"], "F002"], [["طلب تجريبي ينتظر التسعير", "A sample request is waiting for a price"], "F002"]],
      Investor: [[["متجر تجريبي جديد للمقارنة", "A new sample store to compare"], "I002"], [["رسالة تجريبية من صاحب متجر", "A sample message from a store owner"], "I006"]],
    }[area];
    choose(demo, demo.t("الإشعارات", "Notifications"), demo.t("إشعارات تجريبية.", "Sample notifications."),
      list.map(([[ar, en], to]) => [demo.t(ar, en), () => shut(() => demo.go(to))]));
  };
  /* The own picture. The design has no account page for these three, so the list names the pages they do have. */
  const BORROWED = ["S014", "S015", "S016", "S017", "S018"];
  const OWN_PICTURE = "#souqak-account, .vf-actions .vf-action:last-child";
  const account = (element, demo) => {
    const home = ["الرئيسية", "Home"], messages = ["الرسائل", "Messages"];
    const [ar, en, pages] = {
      Supplier: ["صفحة حساب المورد لم تُصمَّم بعد.", "The account page of a supplier is not designed yet.", [[home, "S001"], [messages, "S008"], [["المحفظة", "Wallet"], "S012"]]],
      Factory: ["صفحة حساب المصنع لم تُصمَّم بعد.", "The account page of a factory is not designed yet.", [[home, "F001"], [["طلبات التصنيع", "Manufacturing requests"], "F002"]]],
      Investor: ["صفحة حساب المستثمر لم تُصمَّم بعد.", "The account page of an investor is not designed yet.", [[home, "I001"], [messages, "I006"]]],
    }[demo.frames[demo.frame].area];
    choose(demo, demo.t("حسابي", "My account"), demo.t(ar, en), [
      ...pages.filter(([, to]) => to !== demo.frame).map(([name, to]) => [demo.t(...name), () => shut(() => demo.go(to))]),
      [demo.t("تسجيل الخروج", "Sign out"), () => shut(() => { demo.save({ signedIn: false }); demo.go("W011"); })],
    ]);
  };
  const top = [
    { from: BUSINESS, not: [...COVERED, "F001"], on: ".vf-category", to: "W003" },
    { from: BUSINESS, not: [...COVERED, "F001"], on: ".vf-actions .vf-action:first-child", to: "W036" },
    opens(BUSINESS, ".vf-actions .vf-action:nth-child(2)", notices, { not: [...COVERED, "F001"] }),
    /* The vendor's menu borrows the factory screens. There the picture is still the vendor's. */
    { from: BORROWED, on: OWN_PICTURE, when: (demo) => demo.read().kind === "merchant", to: "V017" },
    opens(BUSINESS, OWN_PICTURE, account, { not: COVERED }),
  ];
  /* Filters the list of the page. A page without a list says so. */
  const searchPage = (demo, words) => {
    const items = [...document.querySelectorAll("main tbody tr, main li.card, main .q-traders > li, main #shops > *, main li.person, main li:has(> button.person), main .alerts li, main #notices li")];
    const wanted = words.trim().toLowerCase();
    if (!items.length) { if (wanted) say(demo, "لا توجد قائمة في هذه الصفحة للبحث فيها.", "There is no list on this page to search."); return; }
    let found = 0;
    for (const item of items) {
      const hit = !wanted || item.textContent.toLowerCase().includes(wanted);
      flag(item, "search", !hit);
      found += hit ? 1 : 0;
    }
    if (wanted) say(demo, `نتائج البحث في هذه الصفحة: ${found}`, `${found} ${found === 1 ? "result" : "results"} on this page`);
  };

  /* ---------- row controls ---------- */
  const details = (demo, row, ...extra) => {
    const quote = (kept(demo).quotes || []).find((item) => item.id === row.dataset.souqakQuote);
    panel(demo, demo.t("التفاصيل", "Details"), pairs([...rowFacts(row), ...(quote ? quoteFacts(demo, quote) : [])]), extra.length ? actions(...extra) : null);
  };
  const toQuote = (demo) => button(demo.t("إنشاء عرض سعر", "Create a quote"), () => shut(() => demo.go("S003")), MAIN);
  const toChat = (demo) => button(demo.t("مراسلة التاجر", "Message the trader"), () => shut(() => demo.go("S008")));
  const rowMenu = {
    S001: (demo, row) => [[demo.t("عرض التفاصيل", "View details"), () => details(demo, row, toQuote(demo))], [demo.t("إنشاء عرض سعر", "Create a quote"), () => shut(() => demo.go("S003"))], [demo.t("مراسلة التاجر", "Message the trader"), () => shut(() => demo.go("S008"))]],
    S002: (demo, row) => [[demo.t("عرض التفاصيل", "View details"), () => details(demo, row, toChat(demo))], [demo.t("مراسلة التاجر", "Message the trader"), () => shut(() => demo.go("S008"))],
      [demo.t("سحب العرض", "Withdraw the quote"), () => choose(demo, demo.t("سحب العرض", "Withdraw the quote"), demo.t(`يُسحب العرض ${rowId(row)} في هذا العرض التجريبي فقط.`, `Quote ${rowId(row)} is withdrawn in this demo only.`), [[demo.t("نعم، اسحب العرض", "Yes, withdraw it"), () => {
        mark(demo, "withdrawn", rowId(row), true);
        setBadge(demo, row, demo.t("مسحوب", "Withdrawn"), "");
        row.dataset.souqakStatus = "ended";
        shut();
        say(demo, "سُحب العرض.", "The quote was withdrawn.");
      }]])]],
    S009: (demo, row) => [[demo.t("عرض التفاصيل", "View details"), () => details(demo, row)],
      [demo.t("تعديل المخزون", "Edit stock"), () => form(demo, demo.t("تعديل المخزون", "Edit stock"), [{ name: "stock", label: demo.t("الكمية في المخزون", "Pieces in stock"), type: "number", min: 0, value: String(amount(row.cells[4])) }], demo.t("حفظ", "Save"), (values) => {
        mark(demo, "stock", rowId(row), Number(values.stock));
        setStock(demo, row, Number(values.stock));
        shut();
        say(demo, "تغير المخزون في هذا العرض.", "The stock changed in this demo.");
      })],
      [demo.t("إزالة من القائمة", "Remove from the list"), () => choose(demo, demo.t("إزالة المنتج", "Remove the product"), demo.t("يُزال من القائمة التجريبية فقط.", "It is removed from the sample list only."), [[demo.t("نعم، أزله", "Yes, remove it"), () => {
        mark(demo, "removed", rowId(row), true);
        flag(row, "removed", true);
        shut();
        say(demo, "أُزيل المنتج من القائمة.", "The product was removed from the list.");
      }]])]],
    S010: (demo, row) => [[demo.t("عرض التفاصيل", "View details"), () => details(demo, row)], [demo.t("تغيير الحالة", "Change status"), () => orderStatus(demo, rowId(row))], [demo.t("رفض الطلب", "Reject order"), () => orderReject(demo, rowId(row))]],
    S012: (demo, row) => [[demo.t("عرض التفاصيل", "View details"), () => details(demo, row)], [demo.t("تنزيل إيصال تجريبي", "Download a sample receipt"), () => sampleFile(demo, "receipt", rowFacts(row).map((fact) => fact.join(": ")))]],
  };
  const openRowMenu = (element, demo) => {
    const row = element.closest("tr");
    choose(demo, demo.t("خيارات", "Options"), rowFacts(row)[0].join(": "), rowMenu[demo.frame](demo, row));
  };
  const range = (demo, column) => form(demo, demo.t("تصفية متقدمة", "Advanced filter"), [
    { name: "from", label: demo.t("السعر من (ر.س)", "Price from (SAR)"), type: "number", min: 0, optional: true },
    { name: "to", label: demo.t("السعر إلى (ر.س)", "Price to (SAR)"), type: "number", min: 0, optional: true },
  ], demo.t("تطبيق", "Apply"), ({ from, to }) => {
    let shown = 0;
    for (const row of bodyRows()) {
      const value = amount(row.cells[column]);
      const inside = (!from || value >= Number(from)) && (!to || value <= Number(to));
      flag(row, "range", !inside);
      shown += inside ? 1 : 0;
    }
    shut();
    say(demo, `الصفوف المطابقة: ${shown}. اترك الحقلين فارغين لإظهار الكل.`, `${shown} ${shown === 1 ? "row matches" : "rows match"}. Leave both fields empty to show all.`);
  }, demo.t("اترك الحقلين فارغين لإظهار كل الصفوف.", "Leave both fields empty to show every row."));

  const paging = (element, demo) => {
    const nav = element.closest("nav");
    const numbers = [...nav.querySelectorAll("button")].filter((item) => /\d/.test(item.textContent));
    let at = numbers.indexOf(element);
    if (at < 0) {
      const now = numbers.findIndex((item) => item.getAttribute("aria-current") === "page");
      const forward = element === [...nav.querySelectorAll("button")].at(-1);
      const order = [...numbers].sort((a, b) => Number(a.textContent) - Number(b.textContent));
      const next = order[Math.max(0, Math.min(order.length - 1, order.indexOf(numbers[now]) + (forward ? 1 : -1)))];
      at = numbers.indexOf(next);
    }
    numbers.forEach((item) => item.removeAttribute("aria-current"));
    numbers[at].setAttribute("aria-current", "page");
    const page = numbers[at].textContent.trim();
    say(demo, `الصفحة ${page}. هذه كل البيانات التجريبية.`, `Page ${page}. All sample rows are shown.`);
  };

  /* ---------- chats ---------- */
  const messages = () => [...document.querySelectorAll(".thread .bubble, .log .msg p")].map((item) => {
    const copy = item.cloneNode(true);
    copy.querySelector(".sr")?.remove();
    return copy.textContent.replace(/\s+/g, " ").trim();
  });
  const chatSearch = (demo) => {
    const results = h("ul", { "aria-live": "polite", style: { margin: "0", paddingInlineStart: "20px", display: "grid", gap: "6px" } });
    const input = h("input", { id: "souqak-chat-find", type: "search", style: FIELD, autocomplete: "off" });
    const update = () => {
      const wanted = input.value.trim().toLowerCase();
      const found = messages().filter((text) => text.toLowerCase().includes(wanted));
      results.replaceChildren(...(found.length ? found : [demo.t("لا توجد رسائل مطابقة.", "No matching message.")]).map((text) => h("li", { text })));
    };
    input.addEventListener("input", update);
    panel(demo, demo.t("البحث في المحادثة", "Search in this conversation"), h("label", { for: "souqak-chat-find", text: demo.t("كلمة البحث", "Words to find") }), input, results);
    update();
    input.focus();
  };
  const attach = (demo, files, use) => choose(demo, demo.t("إرفاق ملف تجريبي", "Attach a sample file"),
    demo.t("ملفات تجريبية فقط. لا يُقرأ أي ملف من جهازك.", "Sample files only. Nothing is read from your device."),
    files.map((name) => [name, () => use(name)]));
  const toCompose = (demo, name) => {
    const input = document.querySelector("#compose, #write");
    input.value = name;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    shut(() => input.focus());
    say(demo, "أُضيف الملف التجريبي إلى رسالتك. اضغط إرسال.", "The sample file is in your message. Press Send.");
  };
  const chatFiles = (element, demo) => {
    const name = element.getAttribute("aria-label") || "";
    const files = /صورة|picture|photo/i.test(name) ? ["sample-product-photo.png", "sample-shelf-photo.png"]
      : /رابط|link/i.test(name) ? ["https://example.com/sample-catalog", "https://example.com/sample-product"]
        : ["sample-price-list.pdf", "sample-catalog.pdf", "sample-product-photo.png"];
    attach(demo, files, (file) => toCompose(demo, file));
  };

  /* ---------- the manufacturing request ---------- */
  /* The page keeps its own entries. The demo keeps what only the demo added: a sample picture and sample files. */
  const chosenPicture = (demo) => {
    document.getElementById("souqak-picture")?.remove();
    const name = kept(demo).picture;
    if (name) document.querySelector("fieldset.photos")?.append(h("p", { id: "souqak-picture", role: "status", text: demo.t(`صورة تجريبية مختارة: ${name}`, `Sample picture chosen: ${name}`) }));
  };
  const picture = (element, demo) => attach(demo, ["sample-product-a.png", "sample-product-b.png", "sample-product-c.png"], (name) => {
    keep(demo, "picture", name);
    chosenPicture(demo);
    shut();
  });
  const fileRow = (demo, name) => {
    const list = document.querySelector("ul.files");
    if (!list) return;
    const download = h("button", { type: "button", class: "tool", text: "⭳", "aria-label": demo.t(`تنزيل ${name}`, `Download ${name}`) });
    const remove = h("button", { type: "button", class: "tool remove souqak-remove", text: "✕", "aria-label": demo.t(`حذف ${name}`, `Remove ${name}`) });
    const row = h("li", { "data-souqak-file": name },
      h("span", { class: "file-art", "aria-hidden": "true" }),
      h("div", { class: "file-text" }, h("p", { class: "file-name" }, h("bdi", { text: name })), h("p", { class: "file-size", text: demo.t("ملف تجريبي", "Sample file") })),
      download, remove);
    const art = document.querySelector("ul.files .file-art");
    if (art) row.firstChild.replaceWith(art.cloneNode(true));
    /* The page's own remove works on its two sample rows only. */
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      keep(demo, "files", (kept(demo).files || []).filter((item) => item !== name));
      row.remove();
      document.getElementById("files-empty").hidden = list.children.length > 0;
      document.getElementById("files-status").textContent = demo.t(`حُذف ${name}`, `${name} removed`);
    });
    list.append(row);
    document.getElementById("files-empty").hidden = true;
  };
  const upload = (element, demo) => attach(demo, ["sample-design.pdf", "sample-logo.png", "sample-packaging.ai"], (name) => {
    if (!(kept(demo).files || []).includes(name)) {
      add(demo, "files", name);
      fileRow(demo, name);
    }
    shut();
    say(demo, "أُضيف ملف تجريبي.", "A sample file was added.");
  });

  const viewAll = (element, demo) => {
    const head = element.closest(".rowhead");
    const title = plain(head.querySelector("h2"));
    const list = head.nextElementSibling;
    const items = [...(list?.querySelectorAll("li") || [])].map((item, i) => plain(item.querySelector("h2, h3") || item) || demo.t(`عينة ${i + 1}`, `Sample ${i + 1}`));
    if (!items.length) return panel(demo, title, line(demo.t("لا توجد عناصر في هذا العرض.", "Nothing to show in this demo.")));
    panel(demo, title, line(demo.t("كل ما في هذه العينة.", "Everything in this sample.")), listOf(items));
  };

  const extras = [
    opens("S001", ".quick button", (element, demo) => newProduct(demo), { text: [/^إضافة منتج/, /^Add a product/] }),
    opens("S009", ".l-main", (element, demo) => newProduct(demo)),
    opens("S001", ".requests .k-row-actions button:first-child", (element, demo) => details(demo, element.closest("tr"), toQuote(demo), toChat(demo))),
    opens(["S002", "S009", "S012"], ".k-row-actions button:first-child", (element, demo) => details(demo, element.closest("tr"))),
    opens("S001", ".requests .k-row-actions button:last-child", openRowMenu),
    opens(["S002", "S009", "S010", "S012"], ".k-row-actions button:last-child", openRowMenu),
    opens("S009", ".l-advanced", (element, demo) => range(demo, 3)),
    opens("S010", ".l-advanced", (element, demo) => range(demo, 5)),
    opens("S010", ".l-main", (element, demo) => {
      const counts = {};
      for (const row of bodyRows()) { const name = plain(row.querySelector(".k-badge")); counts[name] = (counts[name] || 0) + 1; }
      summary(demo, demo.t("ملخص الطلبات", "Order summary"), "orders", [[demo.t("عدد الطلبات", "Orders"), String(bodyRows().length)], ...Object.entries(counts).map(([name, count]) => [name, String(count)])]);
    }),
    opens("S011", ".d-main", (element, demo) => orderStatus(demo, plain(document.querySelector("#d-title bdi")))),
    opens("S011", ".d-reject", (element, demo) => orderReject(demo, plain(document.querySelector("#d-title bdi")))),
    { from: ["S002", "S009", "S010", "S012"], on: ".l-pages button", see: "#souqak-say", run: (element, demo) => { paging(element, demo); return false; } },
    { from: ["S014", "F002"], on: ".pager nav button", see: "#souqak-say", run: (element, demo) => { paging(element, demo); return false; } },
    { from: ["S004", "S005"], on: ".q-draft", see: "#souqak-say", run: (element, demo) => { say(demo, "المسودة محفوظة في هذه النافذة. تعود إليها من «إنشاء عرض سعر».", "The draft is saved in this browser tab. Open “Create a quote” to return to it."); return false; } },
    { from: ["S016", "S017", "S018"], on: ".actions button.btn.soft", see: "#souqak-say", run: (element, demo) => { say(demo, "المسودة محفوظة في هذه النافذة فقط. لم يُرسل أي شيء.", "The draft is saved in this browser tab only. Nothing was sent."); return false; } },
    opens("S013", ".w-change", (element, demo) => choose(demo, demo.t("الحساب البنكي", "Bank account"), demo.t("حسابان تجريبيان.", "Two sample accounts."),
      ["9980", "4421"].map((last) => [demo.t(`حساب تجريبي ينتهي بالرقم ${last}`, `Sample account ending in ${last}`), () => { document.querySelector(".w-card bdi").textContent = last; shut(); }]))),
    opens("S008", "button.sq:first-of-type", (element, demo) => chatSearch(demo)),
    opens("S008", "button.sq:last-of-type", (element, demo) => choose(demo, demo.t("خيارات المحادثة", "Conversation options"), demo.t("محادثة تجريبية.", "A sample conversation."), [
      [demo.t("إنشاء عرض سعر", "Create a quote"), () => shut(() => demo.go("S003"))], [demo.t("عروض الأسعار", "Quotes"), () => shut(() => demo.go("S002"))], [demo.t("البحث في المحادثة", "Search in this conversation"), () => chatSearch(demo)]])),
    opens("S008", "button.at", chatFiles),
    opens("I006", "button.tool:first-of-type", (element, demo) => chatSearch(demo)),
    opens("I006", "button.tool:last-of-type", (element, demo) => choose(demo, demo.t("خيارات المحادثة", "Conversation options"), demo.t("محادثة تجريبية.", "A sample conversation."), [
      [demo.t("عرض المتجر", "View the store"), () => shut(() => demo.go("I005"))], [demo.t("البحث في المحادثة", "Search in this conversation"), () => chatSearch(demo)]])),
    opens("I006", "#form button.add", chatFiles),
    opens("S015", ".rowhead button.all", viewAll),
    opens("S016", ".tiles button.add", picture),
    opens("S017", "button.drop", upload),
    opens("S018", ".actions button.btn.main", (element, demo) => finishRequest(demo)),
    { from: "S017", on: ".files button.tool:not(.remove)", see: "#souqak-say", run: (element, demo) => { sampleFile(demo, "design-file", [element.getAttribute("aria-label")]); return false; } },

    opens("F001", "#actions button:nth-child(1)", (element, demo) => newRequest(demo)),
    opens("F001", "#actions button:nth-child(3)", (element, demo) => quoteFor(demo, [...document.querySelectorAll("#request-rows tr[data-key]")].filter((row) => ["new", "busy"].includes(stateOf(row))).map((row) => row.dataset.key))),
    opens("F001", "#actions button:nth-child(4)", (element, demo) => summary(demo, demo.t("تقرير المصنع", "Factory report"), "factory-report",
      [...document.querySelectorAll("#metrics > div")].map((card) => [card.querySelector("dt").lastChild.textContent, plain(card.querySelector("dd"))]))),
    opens("F001", "[aria-labelledby='products-title'] .panel-heading button", (element, demo) => panel(demo, demo.t("أكثر المنتجات طلباً", "Most requested products"), listOf([...document.querySelectorAll("#product-rows tbody tr")].map((row) => [...row.cells].map(plain).join(" · "))))),
    opens("F001", "[aria-labelledby='notice-title'] .panel-heading button", (element, demo) => panel(demo, demo.t("الإشعارات", "Notifications"), listOf([...document.querySelectorAll("#notices li")].map(plain)))),
    opens("F001", "[aria-labelledby='revenue-title'] .panel-heading button", (element, demo) => choose(demo, demo.t("فترة الإيرادات", "Revenue period"), demo.t("أرقام تجريبية.", "Sample figures."),
      REVENUE.map((period) => [demo.t(...period.name), () => { drawRevenue(demo, period); shut(); }]))),
    opens("F002", ".head-a button.btn.main", (element, demo) => newRequest(demo)),
    opens(["F001", "F002"], "button.act.dots", (element, demo) => {
      const row = element.closest("tr"), id = row.dataset.key;
      choose(demo, demo.t(`الطلب #${id}`, `Request #${id}`), demo.t("خيارات الطلب", "Request options"), [
        [demo.t("عرض الطلب", "View request"), () => shut(() => row.querySelector("[data-view]").click())],
        [demo.t("إنشاء عرض سعر", "Create a quote"), () => quoteFor(demo, [], id)],
        [demo.t("مراسلة التاجر", "Message the trader"), () => messageFor(demo, id)],
        ...(stateOf(row) === "stop" ? [] : [[demo.t("رفض الطلب", "Reject request"), () => requestReject(demo, id)]]),
      ]);
    }),
    opens("F003", ".drawer footer .btn.all", (element, demo) => quoteFor(demo, [], drawerId())),
    opens("F003", ".drawer footer .btn.edge", (element, demo) => messageFor(demo, drawerId())),
    opens("F003", "#refuse", (element, demo) => requestReject(demo, drawerId())),
    { from: "F003", on: ".drawer button.down", see: "#souqak-say", run: (element, demo) => { sampleFile(demo, "attachment", [element.getAttribute("aria-label")]); return false; } },

    opens("I002", ".btn.soft", (element, demo) => {
      const table = document.querySelector("main table");
      const names = [...table.querySelectorAll("thead th")].filter((cell) => !cell.hidden).slice(1).map(plain);
      summary(demo, demo.t("تقرير المقارنة", "Comparison report"), "store-comparison",
        [...table.querySelectorAll("tbody tr")].map((row) => {
          const cells = [...row.cells].filter((cell) => !cell.hidden);
          return [plain(cells[0]), cells.slice(1).map((cell, i) => `${names[i]}: ${plain(cell)}`).join(" · ")];
        }));
    }),
    opens("I003", ".ask button.btn.main", (element, demo) => form(demo, demo.t("طلب عرض سعر", "Request a quote"), [
      { name: "store", label: demo.t("المتجر", "Store"), type: "select", options: [...new Set([...document.querySelectorAll("#shops h3")].map(plain))] },
      { name: "product", label: demo.t("المنتج المطلوب", "Product wanted") },
      { name: "quantity", label: demo.t("الكمية", "Quantity"), type: "number" },
    ], demo.t("إرسال الطلب", "Send request"), (values) => {
      add(demo, "asks", values);
      showAsks(demo);
      shut();
      say(demo, "أُضيف طلبك إلى القائمة. هذا عرض تجريبي ولم يُرسل.", "Your request was added to the list. This is a demo, so it was not sent.");
    })),
  ];

  /* What each frame shows from what was done earlier, and the controls that are not buttons. */
  const complete = (demo, frame) => {
    const biz = kept(demo);
    if (frame === "S002") (biz.quotes || []).forEach((quote) => quoteRow(demo, quote));
    if (frame === "S009") (biz.products || []).forEach((product) => productRow(demo, product));
    if (frame === "F001") (biz.requests || []).forEach((request) => overviewRow(demo, request));
    if (frame === "F002") (biz.requests || []).forEach((request) => requestRow(demo, request));
    for (const row of bodyRows()) {
      if (!row.cells[0]) continue;
      const id = rowId(row);
      if (frame === "S002" && biz.withdrawn?.[id]) { setBadge(demo, row, demo.t("مسحوب", "Withdrawn"), ""); row.dataset.souqakStatus = "ended"; }
      if (frame === "S009") {
        const sku = plain(row.cells[0].querySelector("small bdi"));
        if (biz.stock?.[sku] !== undefined) setStock(demo, row, biz.stock[sku]);
        if (biz.removed?.[sku]) flag(row, "removed", true);
      }
    }
    if (["S010", "S011"].includes(frame)) for (const [id, change] of Object.entries(biz.orders || {})) showOrder(demo, id, change);
    if (["F001", "F002"].includes(frame)) showRequests(demo);
    if (frame === "F003") showDrawer(demo);
    if (frame === "I003") showAsks(demo);
    if (frame === "S016") chosenPicture(demo);
    if (frame === "S017") for (const name of biz.files || []) fileRow(demo, name);

    /* The pages filter their rows by the old state, so changed and new rows are checked again. */
    const again = () => {
      const tab = document.querySelector("[role=tab][aria-selected=true]")?.dataset.tab;
      const words = document.getElementById("q")?.value.trim().toLowerCase() || "";
      const status = document.getElementById("status")?.value || "";
      for (const row of document.querySelectorAll("#rows tbody tr[data-souqak-status]")) {
        row.hidden = !row.textContent.toLowerCase().includes(words) || Boolean(status && status !== row.dataset.souqakStatus)
          /* A new quote waits for a reply, which the page counts under "In progress". */
          || Boolean(row.dataset.souqakQuote && tab && !["new", "working"].includes(tab));
      }
    };
    document.getElementById("q")?.addEventListener("input", again);
    document.getElementById("status")?.addEventListener("change", again);
    for (const item of document.querySelectorAll("[role=tab]")) for (const type of ["click", "keydown"]) item.addEventListener(type, () => setTimeout(again, 0));

    if (frame === "F001") {
      const spot = document.querySelector(".masthead small");
      spot?.replaceWith(h("button", { type: "button", id: "souqak-account", class: "quiet", text: demo.t("الحساب", "Account") }));
      const search = document.querySelector(".masthead button.search");
      search?.replaceWith(h("input", { type: "search", class: "search", "aria-label": search.textContent, placeholder: search.textContent, oninput: (event) => searchPage(demo, event.target.value) }));
    }
    const search = document.querySelector(".vf-search input");
    if (search) {
      search.disabled = false;
      search.removeAttribute("aria-describedby");
      search.addEventListener("input", () => searchPage(demo, search.value));
    }
    for (const select of document.querySelectorAll("#size, .pager select, #currency")) {
      select.disabled = false;
      select.removeAttribute("aria-describedby");
      if (select.options.length < 2 && select.id !== "currency") for (const size of [25, 50]) select.append(h("option", { text: String(size) }));
      select.addEventListener("change", () => say(demo, "هذه كل البيانات التجريبية.", "All sample rows are shown."));
    }
    note(demo, "currency-note", "عروض العينة بالريال السعودي فقط.", "Sample quotes are in Saudi riyals only.");
    /* The galleries' own lines about what did not work are no longer true. */
    for (const element of document.querySelectorAll("p, small, span.vf-note")) {
      if (!element.querySelector(":not(bdi)") && /غير متاح|unavailable/i.test(element.textContent)) element.style.display = "none";
    }
  };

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
    const own = document.getElementById("language");
    if (!own) return;
    /* A copy leaves the page's own listener behind, which would first draw the old content again. */
    const copy = own.cloneNode(true);
    copy.addEventListener("click", () => demo.go(demo.frame, demo.lang === "ar" ? "en" : "ar"));
    own.replaceWith(copy);
  };

  /* Escape or a click beside a drawer goes back to its list, like the close button. */
  const drawerExits = (demo, frame, shade, list, lists) => {
    const open = () => !panelOpen() && demo.frame === frame && document.querySelector(shade);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && open()) leave(demo, list, lists); }, true);
    document.addEventListener("click", (event) => { if (open() && event.target.matches?.(shade)) leave(demo, list, lists); }, true);
  };

  /* On phones the floating Demo guide button would cover the buttons at the foot of a drawer. */
  const clearGuide = (selector) => {
    const foot = document.querySelector(selector);
    if (foot && innerWidth < 700) foot.style.paddingBlockEnd = "68px";
  };

  /* Sample values of I002, a row for each measure and a column for each store. The gallery page has one value in every column. */
  const COMPARED = [
    ["+32%", "+18%", "+41%", "+12%"],
    ["+24%", "+15%", "+9%", "+11%"],
    ["245", "310", "186", "128"],
    ["+30%", "+22%", "+36%", "+14%"],
    ["+3%", "+5%", "+2%", "+4%"],
    ["+28%", "+35%", "+31%", "+17%"],
    ["+16%", "+12%", "+21%", "+9%"],
  ];
  const compareStores = () => {
    /* The first store has one name on its card and another in the table: the table follows the cards. */
    const names = [...document.querySelectorAll("article.store h2")].map((name) => name.textContent.trim());
    [...document.querySelectorAll("#compare thead th .mid")].forEach((head, i) => { if (names[i]) head.lastChild.textContent = names[i]; });
    [...document.querySelectorAll("#compare tbody tr")].forEach((row, r) => {
      [...row.querySelectorAll("td")].forEach((cell, i) => {
        const value = cell.querySelector(".up > :last-child");
        if (value && COMPARED[r]?.[i]) value.textContent = COMPARED[r][i];
        if (names[i]) cell.dataset.label = names[i];
      });
    });
  };

  /* The quote's totals: Latin digits like the rest of the box, also after each change. The shipping cost is typed on S005,
     so until then S004 says so instead of "free". */
  const quoteTotals = (demo) => {
    const list = document.querySelector(".q-summary dl");
    if (!list) return;
    const write = () => {
      for (const element of list.querySelectorAll("#t-count, #t-sub, #t-save, #t-ship, #t-total")) {
        const later = element.id === "t-ship" && ["S004", "S007"].includes(demo.frame) && stored(QUOTE).ship === undefined;
        const text = later ? demo.t("تُحدد في الخطوة التالية", "Set in the next step") : digits(element.textContent).replace(/٬/g, ",").replace(/٫/g, ".");
        if (element.textContent !== text) element.textContent = text;
      }
    };
    write();
    new MutationObserver(write).observe(list, { childList: true, characterData: true, subtree: true });
  };

  const arrive = {
    S004: quoteTotals,
    S005: (demo) => {
      quoteTotals(demo);
      freshDate();
      note(demo, "foot-note", "في هذا العرض لا يُرسل أي شيء.", "This demo sends nothing.");
    },
    /* One message only: the page's own lines say both "sent" and "not sent". */
    S006: (demo) => {
      quoteTotals(demo);
      freshDate();
      const quote = (kept(demo).quotes || []).at(-1);
      const own = document.getElementById("done-note");
      if (own) own.hidden = true;
      note(demo, "done-text",
        quote ? "حُفظ العرض في قائمة عروضك التجريبية. لم يُرسل أي شيء إلى تاجر حقيقي." : "هذا تأكيد تجريبي. لم يُرسل أي شيء.",
        quote ? "The quote is saved in your sample quotes list. Nothing was sent to a real trader." : "This is a sample confirmation. Nothing was sent.");
      if (!quote) return;
      document.getElementById("done-text")?.setAttribute("data-souqak-kept", "");
      const number = document.querySelector("#done-number bdi");
      if (number) number.textContent = `#${quote.id}`;
    },
    S018: (demo) => note(demo, "save-note", "في هذا العرض لا يُرسل أي شيء.", "This demo sends nothing."),
    S007: (demo) => {
      quoteTotals(demo);
      /* The page marks two samples that "Add" then refuses. In the demo they are really chosen. */
      if (document.getElementById("pick-note")?.hidden === false) {
        for (const id of ["p2", "p4"]) document.querySelector(`#picker li[data-id="${id}"] .q-pick`)?.click();
        document.getElementById("pick-note").hidden = true;
      }
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && demo.frame === "S007") setTimeout(() => { demo.frame = "S004"; }, 0);
      }, true);
    },
    S011: (demo) => {
      clearGuide(".d-foot");
      drawerExits(demo, "S011", ".k-overlay", "S010");
    },
    S013: (demo) => {
      note(demo, "w-note", "في هذا العرض لا يُحوَّل أي مبلغ.", "This demo transfers no money.");
      clearGuide(".w-foot");
      drawerExits(demo, "S013", ".k-overlay", "S012");
    },
    F001: (demo) => {
      /* The page draws its own texts again when its language changes, so this follows the language first. */
      wholeLanguage(demo);
      drawHome(demo);
      note(demo, "fixture-note", "بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent.");
      note(demo, "action-note", "إجراءات تجريبية.", "Sample actions.");
    },
    F003: (demo) => {
      clearGuide(".drawer footer");
      drawerExits(demo, "F003", ".shade", "F002", ["F001", "F002"]);
    },
    I002: (demo) => {
      /* The gallery page leaves an empty card beside the revenue chart. The chart takes the full width. */
      const empty = document.querySelector(".two > .card.empty");
      if (empty) {
        empty.style.display = "none";
        empty.parentElement.style.gridTemplateColumns = "minmax(0, 1fr)";
      }
      compareStores();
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
    note(demo, "vf-reason", "عرض تجريبي ببيانات تجريبية. لا يُرسل أي شيء.", "Demo with sample data. Nothing is sent.");
    arrive[frame]?.(demo);
    complete(demo, frame);
    if (frame === "F002") openAsked(demo);
  }]));

  /* The browser may bring a page back as it was left, without what was done on other pages since. */
  let left = "";
  addEventListener("pagehide", () => { left = JSON.stringify(kept(SouqakDemo)); });
  addEventListener("pageshow", (event) => {
    if (event.persisted && FRAMES.includes(SouqakDemo.frame) && left !== JSON.stringify(kept(SouqakDemo))) location.reload();
  });

  SouqakDemo.routes({ rules: [...header, ...top, ...menus, ...sections, ...supplier, ...factory, ...investor, ...extras], enter });
})();
