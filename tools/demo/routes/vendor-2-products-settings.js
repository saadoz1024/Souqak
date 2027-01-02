/* Slice D: vendor products and settings (V022-V029, V035, V037-V052, V054-V062).
   Header and side menu belong to slice C. Sample data only: nothing is uploaded or sent,
   no file of the person is opened, and no password, card or bank number is kept. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const t = (ar, en) => demo.t(ar, en);
  const both = (ar, en) => [ar, en];
  const pick = (pair) => t(pair[0], pair[1]);
  const read = () => demo.read();
  const save = (change) => demo.save(change);

  /* Some pages build their lists with innerHTML, so typed names lose the characters that could start markup. */
  const clean = (text) => String(text).replace(/[<>&"`]/g, "").replace(/\s+/g, " ").trim();

  /* ---------- small building blocks ---------- */
  const make = (tag, text, parent, style) => {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    if (tag === "button") element.type = "button";
    if (style) Object.assign(element.style, style);
    parent?.append(element);
    return element;
  };
  /* The gallery draws its controls switched off. Where they work in the demo they get the design's own colours.
     The pages allow no inline style, so the rules go in a sheet of their own. */
  const style = (css) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets.push(sheet);
  };
  /* The line icons of the design. */
  const ICONS = {
    trash: "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6",
    edit: "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.4 2.6a1 1 0 0 1 3 3l-9 9a2 2 0 0 1-.9.5l-2.9.9a.5.5 0 0 1-.6-.6l.9-2.9a2 2 0 0 1 .5-.9z",
    plus: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M8 12h8M12 8v8",
    sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4",
    search: "M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0M21 21l-4.3-4.3",
    down: "m6 9 6 6 6-6",
  };
  const icon = (name, size = 18) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(key, value);
    svg.style.flex = "none";
    svg.append(document.createElementNS(svg.namespaceURI, "path"));
    svg.firstChild.setAttribute("d", ICONS[name]);
    return svg;
  };
  const PURPLE = "#6b3fa0";
  const plain = { minHeight: "44px", padding: "0 16px", border: `1px solid ${PURPLE}`, borderRadius: "10px", background: "#fff", color: "#4b2a76", font: "inherit", cursor: "pointer" };
  const solid = { ...plain, background: PURPLE, color: "#fff" };
  const field = { display: "block", width: "100%", boxSizing: "border-box", minHeight: "44px", padding: "0 12px", border: "1px solid #c9c7d4", borderRadius: "10px", background: "#fff", color: "#161524", font: "inherit" };

  /* A short message on this page, or on the page that opens next. */
  const say = (ar, en) => {
    let box = $("#souqak-d-say");
    if (!box) {
      box = make("p", "", document.body, {
        position: "fixed", insetInlineEnd: "12px", bottom: "68px", zIndex: "2147482000", margin: "0",
        maxWidth: "min(340px, calc(100vw - 24px))", padding: "10px 16px", borderRadius: "12px",
        background: "#161524", color: "#fff", font: '14px/1.5 "Readex Pro", Tahoma, sans-serif', pointerEvents: "none",
      });
      box.id = "souqak-d-say";
      box.setAttribute("role", "status");
    }
    box.textContent = t(ar, en);
    box.hidden = false;
    clearTimeout(say.timer);
    say.timer = setTimeout(() => { box.hidden = true; }, 5000);
  };
  const flash = (ar, en) => save({ flash: [ar, en] });
  const showFlash = () => {
    const message = read().flash;
    if (!message) return;
    save({ flash: null });
    say(...message);
  };

  /* A dialog in the page's colours. Escape closes it and focus returns to the control that opened it. */
  const dialog = (title, from) => {
    $("dialog.d-box")?.close();
    const box = make("dialog", null, document.body, {
      boxSizing: "border-box", width: "min(440px, calc(100vw - 24px))", maxHeight: "calc(100dvh - 24px)", margin: "auto",
      padding: "24px", border: "0", borderRadius: "16px", background: "#fff", color: "#161524", overflow: "auto",
      boxShadow: "0 24px 60px rgb(22 21 36 / 35%)",
    });
    box.className = "d-box";
    box.dataset.own = "";
    box.setAttribute("aria-label", title);
    make("h2", title, box, { margin: "0 0 12px", fontSize: "20px" });
    const body = make("div", null, box, { display: "grid", gap: "12px" });
    const actions = make("div", null, box, { display: "flex", flexWrap: "wrap", gap: "12px", marginTop: "20px", justifyContent: "flex-end" });
    const add = (label, run, primary) => {
      const button = make("button", label, actions, primary ? solid : plain);
      button.addEventListener("click", () => { if (run?.() !== false) box.close(); });
      return button;
    };
    box.addEventListener("close", () => {
      box.remove();
      if (from?.isConnected && !$("dialog.d-box")) from.focus();
    });
    box.showModal();
    return { box, body, add };
  };
  const ask = (title, text, yes, run, from) => {
    const { body, add } = dialog(title, from);
    make("p", text, body, { margin: "0" });
    add(t("لا، احتفظ بهذا", "No, keep this"), null).autofocus = true;
    add(yes, run, true);
  };
  const askDelete = (title, run, from) =>
    ask(title, t("هل تريد إزالة هذا العنصر؟ يمكنك إضافته لاحقًا إذا غيّرت رأيك.", "Do you want to remove this item? You can add it again later if you change your mind."), t("حذف", "Delete"), run, from);
  const labelled = (parent, label, control) => {
    const wrap = make("label", null, parent, { display: "grid", gap: "4px" });
    make("span", label, wrap);
    wrap.append(control);
    return control;
  };
  const input = (value = "", more = {}) => {
    const element = make("input", null, null, field);
    Object.assign(element, more);
    element.value = value;
    return element;
  };
  const select = (options, value) => {
    const element = make("select", null, null, field);
    for (const [key, label] of options) element.add(new Option(label, key));
    if (value !== undefined) element.value = value;
    return element;
  };

  /* A small menu under its button: arrows move, Escape returns to the button. */
  let openMenu = null;
  const closeMenu = (focus) => {
    if (!openMenu) return;
    const { box, from } = openMenu;
    openMenu = null;
    box.remove();
    if (from.isConnected) {
      from.setAttribute("aria-expanded", "false");
      if (focus) from.focus();
    }
  };
  const menu = (from, items) => {
    const again = openMenu?.from === from;
    closeMenu();
    if (again) return;
    const box = make("div", null, document.body, {
      position: "fixed", zIndex: "2147482500", display: "grid", minWidth: "200px", maxHeight: "60dvh", overflow: "auto",
      padding: "6px", border: "1px solid #dddce3", borderRadius: "12px", background: "#fff", boxShadow: "0 12px 32px rgb(22 21 36 / 22%)",
    });
    box.id = "d-menu";
    box.dataset.own = "";
    box.setAttribute("role", "menu");
    for (const [label, run] of items) {
      const item = make("button", label, box, { minHeight: "44px", padding: "0 12px", border: "0", borderRadius: "8px", background: "#fff", color: "#161524", font: "inherit", textAlign: "start", cursor: "pointer" });
      item.setAttribute("role", "menuitem");
      item.addEventListener("click", () => { closeMenu(true); run(); });
    }
    const at = from.getBoundingClientRect();
    const size = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - size.width - 8))}px`;
    box.style.top = `${at.bottom + size.height + 8 < innerHeight ? at.bottom + 4 : Math.max(8, at.top - size.height - 4)}px`;
    from.setAttribute("aria-haspopup", "menu");
    from.setAttribute("aria-expanded", "true");
    openMenu = { box, from };
    box.firstChild?.focus({ preventScroll: true });
    box.addEventListener("keydown", (event) => {
      const all = [...box.children];
      const index = all.indexOf(document.activeElement);
      const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: all.length - 1 }[event.key];
      if (next !== undefined) { event.preventDefault(); all[(next + all.length) % all.length].focus(); }
      else if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); closeMenu(true); }
    });
  };
  document.addEventListener("pointerdown", (event) => {
    if (openMenu && !openMenu.box.contains(event.target) && !openMenu.from.contains(event.target)) closeMenu();
  }, true);

  /* A neutral sample file stands in for an upload. The person's own files are never asked for. */
  const uploads = (from, many, name, size) => {
    const several = $$(":scope > button", from.parentElement).length > 1;
    const anchor = from.closest("ul") || (several ? from.parentElement : from);
    let list = anchor.nextElementSibling;
    if (!list?.classList.contains("d-files")) {
      list = make("ul", null, null, { listStyle: "none", margin: "8px 0", padding: "0", display: "grid", gap: "8px", gridColumn: "1 / -1" });
      list.className = "d-files";
      list.dataset.own = "";
      anchor.after(list);
    }
    const key = from.id || from.getAttribute("aria-label") || from.textContent.trim().slice(0, 30);
    if (!many) $$(":scope > li", list).filter((item) => item.dataset.for === key).forEach((item) => item.remove());
    if (list.children.length >= 8) { say("الحد الأقصى 8 ملفات تجريبية.", "Eight sample files at most."); return; }
    const row = make("li", null, list, { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "8px 12px", border: "1px solid #dddce3", borderRadius: "10px", background: "#fff", textAlign: "start" });
    row.dataset.for = key;
    const title = many && list.children.length > 1 ? name.replace(".", `-${list.children.length}.`) : name;
    make("strong", title, row);
    make("span", `${t("ملف تجريبي", "Sample file")} · ${size}`, row);
    const bar = make("progress", null, row, { flex: "1 1 120px", accentColor: PURPLE });
    bar.max = 100;
    bar.value = 0;
    bar.setAttribute("aria-label", `${t("تقدم رفع", "Upload progress for")} ${title}`);
    const remove = make("button", t("إزالة", "Remove"), row, plain);
    remove.setAttribute("aria-label", `${t("إزالة", "Remove")} ${title}`);
    remove.addEventListener("click", () => { row.remove(); from.focus(); });
    const timer = setInterval(() => {
      bar.value += 25;
      if (bar.value >= 100 || !row.isConnected) clearInterval(timer);
    }, 120);
    say("أُضيف ملف تجريبي. لا تُفتح ملفاتك.", "A sample file was added. Your own files are not opened.");
  };

  /* The pages say their actions are off. Inside the demo say what is true instead. */
  const note = (selector, ar = "عرض تجريبي: تبقى التغييرات في هذا المتصفح، ولا يُرفع أي ملف.", en = "Demo: changes stay in this browser. No file is uploaded.") => {
    for (const element of $$(selector)) element.textContent = t(ar, en);
  };
  const editable = (selector = "main") => {
    for (let element of $$(`${selector} fieldset, ${selector} input, ${selector} textarea, ${selector} select`)) {
      if (element.type === "file") continue;
      /* React puts a fixed value back into its own field, so a fixed field gets a plain copy. */
      if (element.readOnly && Object.keys(element).some((key) => key.startsWith("__react"))) {
        const copy = element.cloneNode(true);
        element.replaceWith(copy);
        element = copy;
      }
      for (const name of ["disabled", "readonly", "aria-disabled", "aria-describedby"]) element.removeAttribute(name);
    }
  };

  /* What the person changed on a settings page stays for this tab. */
  const FIELDS = "main input:not([type=file]), main textarea, main select, main [role=switch], main [role=checkbox], #app [role=switch]";
  const toggles = (element) => element.matches('[type=checkbox], [type=radio], [role=switch], [role=checkbox]');
  const record = (element) => {
    const index = $$(FIELDS).indexOf(element);
    if (index < 0) return;
    const at = toggles(element) ? demo.frame : `${demo.frame} ${demo.lang}`;
    const forms = { ...read().forms };
    const now = !toggles(element) ? element.value : element.getAttribute("role") ? element.getAttribute("aria-checked") === "true" : element.checked;
    forms[at] = { ...forms[at], [index]: now };
    save({ forms });
  };
  const restore = () => {
    const forms = read().forms ?? {};
    const all = $$(FIELDS);
    for (const [index, value] of Object.entries({ ...forms[demo.frame], ...forms[`${demo.frame} ${demo.lang}`] })) {
      const element = all[index];
      if (!element) continue;
      if (element.getAttribute("role") === "switch" || element.getAttribute("role") === "checkbox") element.setAttribute("aria-checked", String(value));
      else if (toggles(element)) element.checked = value;
      else element.value = value;
    }
  };
  const remember = () => {
    restore();
    document.addEventListener("change", (event) => {
      if (event.target instanceof Element && !event.target.closest("[data-own]")) record(event.target);
    });
  };
  const flip = (element) => {
    element.setAttribute("aria-checked", String(element.getAttribute("aria-checked") !== "true"));
    record(element);
  };

  /* A link between two screens that the page content does not have, under the page heading. */
  const addLink = (id, ar, en) => {
    const heading = $("main h1");
    if (!heading || $(`#${id}`)) return;
    let row = $("#souqak-d-links");
    if (!row) {
      row = make("div");
      row.id = "souqak-d-links";
      /* The heading may sit in a row with a note; the links go below that row. */
      let block = heading;
      while (block.parentElement.tagName !== "MAIN" && block.parentElement.children.length < 3) block = block.parentElement;
      const subtitle = block === heading && block.nextElementSibling?.tagName === "P";
      (subtitle ? block.nextElementSibling : block).after(row);
    }
    const button = make("button", t(ar, en), row, { ...plain, display: "inline-flex", alignItems: "center", margin: "8px 0", marginInlineEnd: "12px" });
    button.id = id;
  };
  const swap = (from, to, root = document.body) => {
    if (!from || !to || from === to) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
    }
  };
  const valueOf = (selector) => ($(selector)?.value || "").trim();
  const need = (selector, ar, en) => {
    if (valueOf(selector)) return true;
    say(ar, en);
    $(selector)?.focus();
    return false;
  };
  /* For walk.mjs: fill a field the way a person would. */
  const fill = (selector, text) => () => {
    const element = document.querySelector(selector);
    if (!element) return;
    const proto = element.tagName === "SELECT" ? HTMLSelectElement : element.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const rules = [];
  const open = {};
  const enter = {};
  /* Rules never reach into this file's own dialogs and menus, or the Demo guide. */
  const rule = (from, on, more) => rules.push({ from, on: `:is(${on}):not([data-own] *, #souqak-demo-guide *)`, ...more });
  /* The phone menu button floats over the fields. Until it is opened it takes a line of its own above the page title. */
  const settleMenu = () => {
    const button = $("#demo-menu");
    if (!button) return;
    /* Some pages lay the menu and the page out side by side, so it goes above the block that holds both. */
    let block = $("main");
    while (block.parentElement !== document.body && !block.previousElementSibling?.matches("header")) block = block.parentElement;
    block.before(button);
    style("#demo-menu[aria-expanded=false] { position: static !important; display: block; margin: 12px 16px; }");
  };
  /* Pages that show their whole side menu on a phone fold it behind a button, as V041 does. */
  const foldMenu = (nav) => {
    if (!nav || !matchMedia("(max-width: 760px)").matches) return;
    const parts = [...nav.children];
    const button = make("button", null, null, { ...field, display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: "600", cursor: "pointer" });
    button.append(t("قائمة الإعدادات", "Settings menu"), icon("down"));
    const show = (on) => {
      button.setAttribute("aria-expanded", String(on));
      for (const part of parts) part.style.display = on ? "" : "none";
    };
    button.addEventListener("click", () => show(button.getAttribute("aria-expanded") !== "true"));
    nav.prepend(button);
    show(false);
  };
  const onEnter = (frame, run) => {
    enter[frame] = () => {
      /* On a phone the Demo guide button would cover the last button of the page. */
      if (matchMedia("(max-width: 699px)").matches) document.body.style.paddingBottom = "72px";
      settleMenu();
      run?.();
      showFlash();
    };
  };

  /* ================= categories, attributes, brands, tags ================= */
  const lists = [
    { list: "V022", form: "V026", view: "categories", add: both("إضافة فئة ＋", "Add category ＋"), column: 0, one: both("الفئة", "category") },
    { list: "V023", form: "V027", view: "attributes", add: both("إضافة سمة ＋", "Add attribute ＋"), column: 1, one: both("السمة", "attribute") },
    { list: "V024", form: "V028", view: "brands", add: both("إضافة علامة تجارية ＋", "Add brand ＋"), one: both("العلامة التجارية", "brand") },
    { list: "V025", form: "V029", view: "tags", add: both("إضافة علامة ＋", "Add tag ＋"), column: 3, one: both("العلامة", "tag") },
  ];
  /* More sample entries, so that search, filters and pages have something to work on. [category, attribute, value, tag, state] */
  const extra = [
    [["دفاتر الرسم", "Sketchbooks"], ["اللمسة", "Finish"], ["مطفي، لامع", "Matte, gloss"], ["جديد", "New arrival"], "published"],
    [["أقلام التخطيط", "Fineliners"], ["سماكة الرأس", "Tip size"], ["0.3، 0.5 مم", "0.3, 0.5 mm"], ["دقيق", "Fine"], "published"],
    [["حقائب القماش", "Canvas bags"], ["الإغلاق", "Closure"], ["سحاب، زر", "Zip, button"], ["يومي", "Everyday"], "draft"],
    [["أحواض النباتات", "Plant pots"], ["القطر", "Diameter"], ["12، 18 سم", "12, 18 cm"], ["منزل", "Home"], "published"],
    [["شموع معطرة", "Scented candles"], ["الرائحة", "Scent"], ["لافندر، ليمون", "Lavender, lemon"], ["هدية", "Gift"], "out"],
    [["ملصقات", "Stickers"], ["الشكل", "Shape"], ["دائري، مربع", "Round, square"], ["ملوّن", "Colorful"], "published"],
    [["أكياس التغليف", "Gift wrap"], ["النمط", "Pattern"], ["سادة، منقط", "Plain, dotted"], ["مناسبات", "Occasions"], "draft"],
    [["حوامل الهاتف", "Phone stands"], ["المادة", "Build"], ["معدن، خشب", "Metal, wood"], ["مكتب", "Desk"], "published"],
  ];
  const extraBrands = [["سحابة الورد", "Rose Cloud"], ["نهر الفضة", "Silver Creek"], ["تلة الزيتون", "Olive Hill"], ["مدار النحل", "Bee Orbit"], ["قوس المطر", "Rain Arc"], ["حديقة الملح", "Salt Garden"], ["مصباح الشمال", "North Lamp"], ["غصن التين", "Fig Branch"]];
  const lang2 = () => (typeof locale === "number" ? locale : demo.lang === "en" ? 1 : 0);
  const L = (ar, en) => (lang2() ? en : ar);
  const baseItems = (view) => view === "brands"
    ? [...brandNames, ...extraBrands].map((name, day) => ({ day, name, count: (day + 2) * 5 }))
    : [...examples, ...extra].map((ex, day) => ({ day, ex }));
  /* Only the changes are kept: the sample rows exist on the list page, not on the form pages. */
  const changes = (view) => ({ added: [], edits: {}, deleted: [], ...read().catalog?.[view] });
  const setChanges = (view, patch) => save({ catalog: { ...read().catalog, [view]: { ...changes(view), ...patch } } });
  const items = (view) => {
    const { added, edits, deleted } = changes(view);
    return [...baseItems(view), ...added].filter((entry) => !deleted.includes(entry.day)).map((entry) => edits[entry.day] ?? entry);
  };
  const nameOf = (entry, item) => (item.view === "brands" ? entry.name : entry.ex[item.column])[lang2()];
  const stateOf = (entry, item) => (item.view === "attributes" && !entry.own ? "published" : entry.ex?.[4]);
  const optionOf = (entry) => entry.option ?? Math.min(entry.day, 3) % 3;
  const OPTIONS = [["قائمة منسدلة", "Dropdown"], ["زر اختيار", "Radio button"], ["مربع اختيار", "Checkbox"]];
  const STATES = { published: ["منشور", "Published"], draft: ["غير منشور", "Unpublished"], out: ["نفد المخزون", "Out of stock"] };

  const shown = { q: "", state: "", option: "", category: "", sort: "old", page: 1, size: 0 };
  const matching = (item) => {
    const q = shown.q.trim().toLocaleLowerCase();
    const found = items(item.view).filter((entry) =>
      (!q || (entry.name ? entry.name : entry.ex.slice(0, 4).flat()).join(" ").toLocaleLowerCase().includes(q))
      && (!shown.state || stateOf(entry, item) === shown.state)
      && (!shown.option || String(optionOf(entry)) === shown.option)
      && (!shown.category || entry.ex[0][lang2()] === shown.category));
    return found.sort((a, b) => (shown.sort === "new" ? b.day - a.day : a.day - b.day));
  };
  const rowButton = (parent, action, label, glyph, day) => {
    const button = make("button", glyph, parent);
    button.dataset.act = action;
    button.dataset.day = day;
    button.setAttribute("aria-label", label);
    return button;
  };
  const drawList = (item) => {
    const view = views[item.view];
    const found = matching(item);
    const pages = Math.max(1, Math.ceil(found.length / shown.size));
    shown.page = Math.min(shown.page, pages);
    const slice = found.slice((shown.page - 1) * shown.size, shown.page * shown.size);
    const holder = $("#d-results");
    holder.replaceChildren();
    if (item.view === "brands") {
      const grid = make("ul", null, holder);
      grid.className = "brand-grid";
      grid.setAttribute("aria-label", view.title[lang2()]);
      for (const entry of slice) {
        const card = make("li", null, grid);
        const mark = make("span", entry.name[lang2()][0], card);
        mark.className = "mark";
        mark.setAttribute("aria-hidden", "true");
        make("strong", entry.name[lang2()], card);
        make("p", `${L("عدد العناصر:", "Items:")} ${new Intl.NumberFormat(L("ar", "en")).format(entry.count)}`, card);
      }
    } else {
      const table = make("table", null, holder);
      table.setAttribute("aria-label", view.title[lang2()]);
      const head = make("tr", null, make("thead", null, table));
      for (const key of view.columns) make("th", words[key][lang2()], head).scope = "col";
      const body = make("tbody", null, table);
      for (const entry of slice) {
        const row = make("tr", null, body);
        row.dataset.day = entry.day;
        for (const key of view.columns) {
          const cellBox = make("td", null, row);
          const label = make("span", words[key][lang2()], cellBox);
          label.className = "row-label";
          label.setAttribute("aria-hidden", "true");
          const text = { category: 0, attribute: 1, value: 2, tag: 3 }[key];
          if (text !== undefined) cellBox.append(entry.ex[text][lang2()]);
          else if (key === "option") cellBox.append(OPTIONS[optionOf(entry)][lang2()]);
          else if (key === "status") make("span", STATES[stateOf(entry, item)][lang2()], cellBox).className = `status ${stateOf(entry, item)}`;
          else if (key === "actions") {
            const actions = make("div", null, cellBox);
            actions.className = "row-actions";
            rowButton(actions, "edit", `${words.edit[lang2()]} ${nameOf(entry, item)}`, "✎", entry.day);
            rowButton(actions, "delete", `${words.delete[lang2()]} ${nameOf(entry, item)}`, "×", entry.day);
          } else cellBox.insertAdjacentHTML("beforeend", cell(key, entry.ex, entry.day, view));
        }
      }
    }
    if (!found.length) make("p", L("لا توجد نتائج مطابقة.", "Nothing matches."), holder);

    const bar = $("#d-pages");
    bar.replaceChildren();
    make("span", `${L("النتائج المعروضة:", "Results shown:")} ${new Intl.NumberFormat(L("ar", "en")).format(found.length)}`, bar);
    const numbers = make("div", null, bar);
    const step = (label, page, off) => {
      const button = make("button", label, numbers);
      button.dataset.page = page;
      button.disabled = off;
      return button;
    };
    step(L("السابق", "Previous"), shown.page - 1, shown.page === 1);
    for (let page = 1; page <= pages; page++) {
      const button = step(String(page), page, false);
      if (page === shown.page) button.setAttribute("aria-current", "page");
    }
    step(L("التالي", "Next"), shown.page + 1, shown.page === pages);
    const sizes = item.view === "brands" ? [20, 40] : [8, 16];
    const size = make("select", null, bar);
    size.setAttribute("aria-label", L("حجم الصفحة", "Page size"));
    for (const n of sizes) size.add(new Option(`${L("حجم الصفحة:", "Page size:")} ${n}`, n));
    size.value = shown.size;
    size.addEventListener("change", () => { shown.size = Number(size.value); shown.page = 1; drawList(item); $("#d-pages select").focus(); });
  };
  const buildList = (item) => {
    const catalog = $("#catalog");
    if (!catalog) return;
    Object.assign(shown, { q: "", state: "", option: "", category: "", sort: "old", page: 1, size: item.view === "brands" ? 20 : 8 });
    catalog.replaceChildren();
    const bar = make("div", null, catalog);
    bar.className = "filters";
    const choice = (key, label, options) => {
      const element = make("select", null, bar);
      element.setAttribute("aria-label", label);
      element.dataset.key = key;
      for (const [value, text] of options) element.add(new Option(text, value));
      element.addEventListener("change", () => { shown[key] = element.value; shown.page = 1; drawList(item); });
      return element;
    };
    const all = L("الكل", "All");
    if (item.view === "categories" || item.view === "attributes")
      choice("state", words.status[lang2()], [["", `${words.status[lang2()]} · ${all}`], ...Object.entries(STATES).map(([key, label]) => [key, label[lang2()]])]);
    if (item.view === "attributes")
      choice("option", words.variant[lang2()], [["", `${words.variant[lang2()]} · ${all}`], ...OPTIONS.map((label, i) => [String(i), label[lang2()]])]);
    const sorts = [["old", L("الأقدم أولًا", "Oldest first")], ["new", L("الأحدث أولًا", "Newest first")]];
    if (item.view === "tags") {
      choice("sort", L("التاريخ", "Date"), sorts);
      choice("category", words.category[lang2()], [["", `${words.category[lang2()]} · ${all}`], ...[...new Set(items("tags").map((entry) => entry.ex[0][lang2()]))].map((name) => [name, name])]);
    }
    if (item.view === "categories" || item.view === "attributes") {
      const more = make("button", L("تصفية متقدمة", "Advanced filters"), bar);
      more.setAttribute("aria-expanded", "false");
      more.id = "d-advanced";
      const sort = choice("sort", L("الترتيب", "Order"), sorts);
      const clear = make("button", L("مسح التصفية", "Clear filters"), bar);
      sort.hidden = clear.hidden = true;
      more.addEventListener("click", () => {
        sort.hidden = clear.hidden = !sort.hidden;
        more.setAttribute("aria-expanded", String(!sort.hidden));
      });
      clear.addEventListener("click", () => { buildList(item); $("#d-advanced").focus(); });
    }
    const search = make("div", null, bar);
    search.className = "search";
    make("span", "⌕", search).setAttribute("aria-hidden", "true");
    const query = make("input", null, search, { border: "0", background: "transparent", font: "inherit", color: "inherit", width: "100%", minHeight: "32px" });
    query.type = "search";
    query.placeholder = L("بحث…", "Search…");
    query.setAttribute("aria-label", L("بحث", "Search"));
    query.addEventListener("input", () => { shown.q = query.value; shown.page = 1; drawList(item); });
    make("div", null, catalog).id = "d-results";
    const pager = make("div", null, catalog);
    pager.className = "pages";
    pager.id = "d-pages";
    drawList(item);
  };
  const actOn = (item, button) => {
    const day = Number(button.dataset.day);
    if (button.dataset.act === "edit") { save({ edit: { view: item.view, entry: items(item.view).find((other) => other.day === day) } }); return; }
    const entry = items(item.view).find((other) => other.day === day);
    askDelete(`${L("حذف", "Delete this")} ${item.one[lang2()]}${L("؟", "?")} ${nameOf(entry, item)}`, () => {
      setChanges(item.view, { deleted: [...changes(item.view).deleted, day] });
      drawList(item);
      say("حُذف من هذا العرض التجريبي.", "Deleted in this demo.");
      setTimeout(() => $("button.add")?.focus(), 0);
    }, button);
  };

  /* The create forms, also used to edit. */
  const forms = {
    V026: { select: null }, V027: { select: "#option-type" }, V028: { select: "#option-type" }, V029: { select: "#category" },
  };
  const formName = 'main input[name="name"]';
  const chosen = (selector) => ($(selector)?.textContent || "").trim();
  const initialChoice = {};
  const editing = (item) => (read().edit?.view === item.view ? read().edit.entry : null);
  const saveForm = (item, publish) => {
    if (!need(formName, "اكتب الاسم أولًا.", "Enter a name first.")) return false;
    const old = editing(item);
    const fresh_ = () => (item.view === "brands" ? 100 : 16) + changes(item.view).added.length;
    const typed = valueOf(formName).slice(0, 60);
    const pair = (before) => (before && before[demo.lang === "en" ? 1 : 0] === typed ? before : [typed, typed]);
    const fields = {};
    for (const element of $$("main input[name], main textarea[name]")) fields[element.name] = element.value.slice(0, 200);
    let next;
    if (item.view === "brands") next = { ...(old ?? { day: fresh_(), count: 0 }), name: pair(old?.name), fields };
    else {
      const ex = [...(old?.ex ?? [["—", "—"], ["—", "—"], ["—", "—"], ["—", "—"], "draft"])];
      ex[item.column] = pair(old?.ex[item.column]);
      ex[4] = publish ? "published" : old ? ex[4] : "draft";
      next = { ...(old ?? { day: fresh_() }), ex, fields, own: true };
      const select = forms[item.form].select;
      if (item.view === "attributes") {
        const values = fields.values?.trim();
        if (values) ex[2] = [values, values];
        const type = chosen("#option-type");
        if (type !== initialChoice["#option-type"]) next.option = /Radio|Button|أزرار|زر/.test(type) ? 1 : /swatch|Check|ألوان|عينات/i.test(type) ? 2 : 0;
        const category = chosen("#category");
        if (category && category !== initialChoice["#category"]) ex[0] = [category, category];
      }
      if (item.view === "tags" && select && chosen(select) !== initialChoice[select]) ex[0] = [chosen(select), chosen(select)];
    }
    if (old) setChanges(item.view, { edits: { ...changes(item.view).edits, [old.day]: next } });
    else setChanges(item.view, { added: [...changes(item.view).added, next] });
    /* The list then opens on the page that holds this entry. */
    save({ edit: null, fresh: { view: item.view, day: next.day } });
    flash(old ? "حُفظت التعديلات في هذا العرض التجريبي." : "أُضيف في هذا العرض التجريبي.", old ? "Changes saved in this demo." : "Added in this demo.");
  };

  for (const item of lists) {
    const { list, form, view, add } = item;
    rule(list, "button.add", { text: add, to: form, run: () => { save({ edit: null }); } });
    /* Brand cards have no row actions. */
    if (view !== "brands") {
      rule(list, "#catalog button[data-act=edit]", { to: form, run: (button) => actOn(item, button) });
      rule(list, "#catalog button[data-act=delete]", { see: "dialog.d-box[open]", run: (button) => actOn(item, button) });
    }
    rule(list, "#d-pages button[data-page]:not([aria-current]):not(:disabled)", { see: "#d-pages [aria-current]", run: (button) => {
      shown.page = Number(button.dataset.page);
      drawList(item);
      $("#d-pages [aria-current]")?.focus();
    } });
    onEnter(list, () => {
      note("#availability", "عرض ببيانات تجريبية.", "Sample data.");
      save({ edit: null });
      buildList(item);
      const fresh = read().fresh;
      if (fresh?.view === item.view) {
        const at = matching(item).findIndex((entry) => entry.day === fresh.day);
        if (at >= 0) { shown.page = Math.floor(at / shown.size) + 1; drawList(item); }
        save({ fresh: null });
      }
      /* The picker on the page changes the view; keep the demo frame in step with it. */
      $("#appearance")?.addEventListener("change", (event) => {
        const next = lists.find((entry) => entry.view === event.target.value);
        if (next && next.list !== list) demo.go(next.list);
      });
      $("#language")?.addEventListener("click", () => buildList(item));
    });

    const fillName = [fill(formName, "Sample")];
    rule(form, "main button", { text: /^(احفظ|Save)$/, to: list, setup: fillName, run: () => saveForm(item, false) });
    rule(form, "main button", { text: /^(نشر|Publish)$/, to: list, setup: fillName, run: () => saveForm(item, true) });
    rule(form, "main button", { text: both("إلغاء", "Cancel"), to: list, run: () => { save({ edit: null }); } });
    rule(form, "main button", { text: [/^(Upload|تحميل|رفع)/, /^Brand (banner|logo)/, /^(لافتة|شعار) /], see: ".d-files li", run: (button) => {
      uploads(button, false, "sample-picture.png", "24 KB");
    } });
    onEnter(form, () => {
      editable();
      note("#unavailable, #review-note");
      note("#upload-reason, #banner-reason, #logo-reason", "يُستخدم ملف تجريبي", "A sample file is used");
      for (const selector of ["#option-type", "#category"]) initialChoice[selector] = chosen(selector);
      const entry = editing(item);
      if (!entry) return;
      const title = `${t("تعديل", "Edit")} ${pick(item.one)}`;
      const heading = $("main h1");
      if (heading) heading.textContent = title;
      for (const element of $$("main input[name], main textarea[name]")) element.value = entry.fields?.[element.name] ?? "";
      const name = $(formName);
      if (name) name.value = view === "brands" ? entry.name[demo.lang === "en" ? 1 : 0] : entry.ex[item.column][demo.lang === "en" ? 1 : 0];
      const values = $('main input[name="values"]');
      if (values && !values.value) values.value = entry.ex[2][demo.lang === "en" ? 1 : 0];
    });
  }

  /* ================= notification settings ================= */
  rule("V035", "main [role=switch], main [role=checkbox]", { run: flip, see: "main [role=switch]" });
  onEnter("V035", () => { editable(); note("#review-note"); remember(); });

  /* ================= shipping companies ================= */
  const connected = () => {
    const carrier = read().carrier;
    if (!carrier) return;
    /* A carrier that was removed or turned off before is shown again, switched on. */
    const state = companyState();
    const off = Object.fromEntries(Object.entries(state.off).filter(([key]) => key !== carrier[1]));
    save({ companies: { off, removed: state.removed.filter((key) => key !== carrier[1]) } });
    const shipped = read().shipped ?? [];
    if (!shipped.some((item) => item[1] === carrier[1])) save({ shipped: [...shipped, carrier] });
  };
  /* A carrier is kept as [Arabic name, English name], whatever order the tile draws them in. */
  const arabic = /[\u0600-\u06FF]/;
  const tile = () => {
    const names = $$("bdi", $('input[name="v038-provider"]:checked').closest("label")).map((e) => e.textContent.trim());
    return [names.find((name) => arabic.test(name)) ?? names[0], names.find((name) => !arabic.test(name)) ?? names[0]];
  };
  /* Carriers the pages are drawn with, in both scripts. */
  const DRAWN = [["قافيلو", "Qafilo"], ["أرامكس", "Aramex"], ["مسار الشمال التجريبي", "North Trail Demo"], ["طريق العنبر التجريبي", "Amber Route Demo"], ["رابط الكثبان التجريبي", "Dune Link Demo"]];
  const showCarrier = (drawn, carrier, root) => {
    const pair = DRAWN.find((names) => names.includes(drawn));
    for (const name of pair ?? [drawn]) swap(name, pick(carrier), root);
  };

  const companyState = () => ({ removed: [], off: {}, ...read().companies });
  const companyOf = (element) => {
    const label = element.getAttribute("aria-label") || "";
    return companies.find((company) => company.name.some((name) => label.endsWith(name)));
  };
  const setCompany = (company, change) => {
    const state = companyState();
    const key = company.name[1];
    if (change === "remove") state.removed = [...state.removed, key];
    else state.off = { ...state.off, [key]: change === "off" };
    save({ companies: state });
    applyCompany(company, change);
    renderList();
  };
  const applyCompany = (company, change) => {
    if (change === "remove") { companies.splice(companies.indexOf(company), 1); return; }
    company.on = change !== "off";
    if (company.status !== "setup") company.status = company.on ? "active" : "inactive";
  };

  rule("V037", "button.add", { text: [/إضافة شركة شحن/, /Add shipping company/], to: "V038" });
  rule("V037", "button.help", { see: "dialog.d-box[open]", run: (button) => {
    const { body, add } = dialog(t("كيف أربط شركة شحن؟", "How do I connect a shipping company?"), button);
    const steps = make("ol", null, body, { margin: "0", paddingInlineStart: "20px" });
    for (const step of [["اختر شركة الشحن أو أضف شركة خاصة.", "Choose a carrier, or add your own."], ["افتح صفحة الربط واملأ خاناتها.", "Open the connection page and fill in its fields."], ["اختبر الاتصال ثم ارجع إلى القائمة.", "Test the connection, then return to the list."]]) make("li", pick(step), steps);
    add(t("إغلاق", "Close"), null, true);
  } });
  rule("V037", "#rows [role=switch]", { see: "#rows [role=switch]", run: (button) => {
    const company = companyOf(button);
    const label = button.getAttribute("aria-label");
    setCompany(company, company.on ? "off" : "on");
    setTimeout(() => $$("#rows [role=switch]").find((other) => other.getAttribute("aria-label") === label)?.focus(), 0);
  } });
  rule("V037", "#rows button.more", { see: "#d-menu", run: (button) => {
    const company = companyOf(button);
    const name = company.name[demo.lang === "en" ? 1 : 0];
    menu(button, [
      [company.on ? t("إيقاف", "Turn off") : t("تفعيل", "Turn on"), () => setCompany(company, company.on ? "off" : "on")],
      [t("بيانات الاتصال", "Connection details"), () => { save({ carrier: [...company.name] }); demo.go("V039"); }],
      [t("إزالة", "Remove"), () => askDelete(`${t("إزالة", "Remove")} ${name}${t("؟", "?")}`, () => {
        setCompany(company, "remove");
        say("أُزيلت الشركة من هذا العرض التجريبي.", "Company removed in this demo.");
      }, button)],
    ]);
  } });
  onEnter("V037", () => {
    note("#action-note, #preview-note", "بيانات تجريبية.", "Sample data.");
    /* The page's own list, so search and filters include these changes. */
    if (typeof companies === "undefined") return;
    for (const typed of read().shipped ?? []) {
      const name = typed.map(clean);
      companies.push({ mark: name[1].slice(0, 2).toUpperCase(), color: "#4b2a76", name, status: "active", on: true, has: [true, true, true], age: ["الآن", "Just now"], date: ["اليوم", "Today"], fresh: true });
    }
    const state = companyState();
    for (const company of [...companies]) {
      if (state.removed.includes(company.name[1])) applyCompany(company, "remove");
      else if (company.name[1] in state.off) applyCompany(company, state.off[company.name[1]] ? "off" : "on");
    }
    renderChrome();
    renderList();
    style(".add { border-color: #7444a4; background: #7444a4; color: #fff; font-weight: 600; cursor: pointer; } .add svg { width: 20px; height: 20px; }");
    $("button.add > span").replaceWith(icon("plus", 20));
  });

  rule("V038", 'body:has(input[value="custom"]:checked) main button', { text: both("التالي", "Next"), to: "V040",
    setup: ['input[value="custom"]'], run: () => { save({ carrier: null }); } });
  rule("V038", "main button", { text: both("التالي", "Next"), to: "V039", run: () => { save({ carrier: tile() }); } });
  rule("V038", "main button", { text: both("إلغاء", "Cancel"), to: "V037" });
  onEnter("V038", () => note("#v038-unavailable", "بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));

  const secrets = 'input[type=text], input[type=password]';
  rule("V039", "button", { text: both("اختبار الاتصال", "Test connection"), to: "V041",
    setup: [() => {
      for (const element of [...document.querySelectorAll(secrets)].slice(0, 3)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "sample");
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }],
    run: () => {
      const empty = $$(secrets).slice(0, 3).find((element) => !element.value.trim());
      if (empty) {
        say("املأ الحقول الثلاثة بقيم تجريبية. لا تُدخل مفاتيح حقيقية.", "Fill the three fields with made-up values. Do not use real keys.");
        empty.focus();
        return false;
      }
      connected();
    },
  });
  rule("V039", "button.secondary", { text: both("إلغاء", "Cancel"), to: "V037" });
  onEnter("V039", () => {
    const carrier = read().carrier;
    /* Whatever carrier the page is drawn with, show the one that was chosen. */
    const drawn = $('h2[id$="company"]')?.textContent.trim();
    if (carrier) showCarrier(drawn, carrier);
  });

  rule("V040", "button", { text: both("حفظ وإضافة الشركة", "Save and add company"), to: "V042",
    /* The typed markup must stay plain text on the carrier list. */
    setup: [fill("main input[autocomplete=off]", "<img src=x onerror=console.error('typed')>Sample carrier")],
    run: () => {
      const first = $("main input");
      const name = clean(first.value).slice(0, 60);
      if (!name) {
        say("اكتب اسم شركة الشحن أولًا.", "Enter the shipping company name first.");
        first.focus();
        return false;
      }
      const invalid = $$("main input").find((element) => !element.checkValidity());
      if (invalid) { invalid.reportValidity(); return false; }
      save({ carrier: [name, name] });
      connected();
    },
  });
  rule("V040", "button", { text: both("إلغاء", "Cancel"), to: "V037" });
  onEnter("V040", () => style(`
    .screen .actions { justify-content: flex-end; }
    .screen .actions button { border-color: #7444a4; background: #fff; color: #7444a4; }
    .screen .actions .primary { background: #7444a4; color: #fff; }
  `));

  for (const frame of ["V041", "V042"]) {
    rule(frame, "main button", { text: both("إضافة شركة شحن جديدة", "Add another shipping company"), to: "V038" });
    rule(frame, "main button", { text: both("العودة إلى إدارة شركات الشحن", "Back to shipping companies"), to: "V037" });
  }
  onEnter("V041", () => {
    const carrier = read().carrier;
    const drawn = $("main dl dd")?.textContent.trim();
    if (carrier) showCarrier(drawn, carrier, $("main"));
    note("#review-note", "بيانات تجريبية. لم يتم ربط أي شركة حقيقية.", "Sample data. No real company was connected.");
  });
  onEnter("V042", () => {
    const carrier = read().carrier;
    const name = $("main dl dd");
    if (carrier && name) name.textContent = pick(carrier);
    note("#v042-unavailable", "بيانات تجريبية. لم يُرسل أي شيء.", "Sample data. Nothing was sent.");
  });

  /* ================= shipping settings ================= */
  const CITIES = [["مدينة تجريبية و", "Sample city F"], ["مدينة تجريبية ز", "Sample city G"], ["مدينة تجريبية ح", "Sample city H"], ["مدينة تجريبية ط", "Sample city I"]];
  /* Changes wait here until "Save shipping settings", and "Cancel" drops them. */
  let zones = null;
  let zoneRows = [];
  let allZones = false;
  /* The page hides its amounts behind dots. These are the design's own. */
  const ZONE_PRICES = ["15.00", "20.00", "25.00", "30.00", "35.00"];
  const price = (amount) => t(`${amount} ر.س`, `SAR ${amount}`);
  const drawZones = () => {
    const list = $("section.zones ul");
    const model = [
      ...zoneRows.map((row, id) => ({ id: String(id), row, price: ZONE_PRICES[id] })),
      ...zones.added.map((zone) => ({ ...zone, row: zoneRows[0] })),
      ...(allZones ? CITIES.slice(2).map((city, i) => ({ id: `all${i}`, city: i + 2, row: zoneRows[0], price: ["40.00", "45.00"][i] })) : []),
    ].filter((zone) => !zones.removed.includes(zone.id));
    list.replaceChildren();
    for (const zone of model) {
      const item = zone.row.cloneNode(true);
      item.dataset.zone = zone.id;
      const button = item.querySelector("button");
      if (zone.city !== undefined) {
        const name = pick(CITIES[zone.city]);
        item.querySelector("b").textContent = name;
        item.querySelector("div span").textContent = t("دولة تجريبية", "Sample country");
        button.setAttribute("aria-label", `${t("خيارات", "Options for")} ${name}`);
      }
      item.querySelector("bdi").textContent = price(zone.price);
      const badge = item.querySelector(".badge");
      const active = zones.active[zone.id] ?? !badge.classList.contains("stop");
      badge.classList.toggle("stop", !active);
      badge.textContent = active ? t("نشطة", "Active") : t("غير نشطة", "Inactive");
      button.removeAttribute("aria-disabled");
      button.removeAttribute("aria-describedby");
      list.append(item);
    }
    const unit = $('button[data-en-label^="Weight unit"]');
    const label = zones.unit === "lb" ? t("رطل", "lb") : t("كجم", "kg");
    if (unit) {
      unit.querySelector("span[data-en]").textContent = label;
      unit.setAttribute("aria-label", `${t("وحدة الوزن:", "Weight unit:")} ${label}`);
    }
  };
  rule("V043", "button.wide", { text: [/إدارة شركات الشحن/, /Manage shipping companies/], to: "V037" });
  rule("V043", "section.zones button.wide", { see: "section.zones ul", run: (button) => {
    allZones = !allZones;
    drawZones();
    button.querySelector("span").textContent = allZones ? t("عرض مناطق أقل", "Show fewer zones") : t("عرض جميع المناطق", "View all zones");
  } });
  rule("V043", "section.zones .head button", { see: "dialog.d-box[open]", run: (button) => {
    const { body, add } = dialog(t("منطقة شحن جديدة", "New shipping zone"), button);
    const city = labelled(body, t("المدينة (تجريبية)", "City (sample)"), select(CITIES.map((c, i) => [i, pick(c)])));
    const cost = labelled(body, t("سعر الشحن", "Shipping price"), select([["10.00", price("10.00")], ["15.00", price("15.00")], ["25.00", price("25.00")]]));
    add(t("إلغاء", "Cancel"));
    add(t("إضافة المنطقة", "Add zone"), () => {
      zones.added.push({ id: `n${Date.now()}`, city: Number(city.value), price: cost.value });
      drawZones();
      say("أُضيفت المنطقة. احفظ الإعدادات لتبقى.", "Zone added. Save the settings to keep it.");
    }, true);
  } });
  rule("V043", "section.zones li button", { see: "#d-menu", run: (button) => {
    const item = button.closest("li");
    const id = item.dataset.zone;
    const active = !item.querySelector(".badge").classList.contains("stop");
    menu(button, [
      [active ? t("إيقاف المنطقة", "Deactivate zone") : t("تفعيل المنطقة", "Activate zone"), () => { zones.active[id] = !active; drawZones(); $(`section.zones li[data-zone="${id}"] button`)?.focus(); }],
      [t("حذف المنطقة", "Delete zone"), () => askDelete(`${t("حذف", "Delete")} ${item.querySelector("b").textContent}${t("؟", "?")}`, () => {
        zones.removed.push(id);
        drawZones();
        setTimeout(() => $("section.zones .head button")?.focus(), 0);
      }, button)],
    ]);
  } });
  rule("V043", 'button[data-en-label^="Weight unit"]', { see: "#d-menu", run: (button) => {
    menu(button, [["kg", t("كجم", "kg")], ["lb", t("رطل", "lb")]].map(([unit, label]) => [label, () => { zones.unit = unit; drawZones(); }]));
  } });
  rule("V043", "button.switch", { run: flip, see: "button.switch" });
  rule("V043", "button.save", { see: "#souqak-d-say", run: () => {
    save({ zones });
    say("حُفظت الإعدادات في هذا العرض التجريبي.", "Settings saved in this demo.");
  } });
  rule("V043", "button", { text: both("إلغاء", "Cancel"), to: "V043", run: () => { save({ forms: { ...read().forms, V043: undefined, [`V043 ${demo.lang}`]: undefined } }); } });
  onEnter("V043", () => {
    note("#why-edit, #why-save", "عرض تجريبي: تبقى التغييرات في هذا المتصفح.", "Demo: changes stay in this browser.");
    zones = { added: [], removed: [], active: {}, unit: "kg", ...JSON.parse(JSON.stringify(read().zones ?? {})) };
    zoneRows = $$("section.zones li").map((item) => item.cloneNode(true));
    allZones = false;
    for (const [selector, value] of [["#free-min", "200.00"], ["#weight", "20"], [".choice .field input", "15.00"]]) $(selector).value = value;
    $(".time strong").textContent = t("1 - 3 أيام عمل", "1 – 3 business days");
    /* The line under each switch explains it, so it is not a reason to hide. */
    for (const element of $$("main [role=switch]")) {
      element.removeAttribute("aria-disabled");
      element.setAttribute("aria-describedby", element.getAttribute("aria-describedby").split(" ")[0]);
    }
    foldMenu($("nav"));
    /* "Shipping zones" in the side menu leads to the zones on this page. */
    if (read().toZones) { save({ toZones: undefined }); $("section.zones").scrollIntoView(); }
    style(`
      button, input[type=radio] { cursor: pointer; }
      input[type=text] { cursor: text; }
      main .switch::before { background: radial-gradient(circle at var(--knob, 12px) 50%, #fff 0 9px, transparent 10px) #c4c8d2; }
      main .switch[aria-checked=true]::before { background-color: #7444a4; }
      .outline, .actions button { border-color: #7444a4; color: #7444a4; }
      .wide { background: #f9fafc; color: #7444a4; }
      footer { justify-content: flex-end; }
      .actions .save { background: #7444a4; color: #fff; }
      .enable .art { display: block; width: 172px; height: 86px; margin-inline-end: -8px; mix-blend-mode: multiply; }
      @media (max-width: 800px) { .enable .art { width: 110px; height: 56px; } }
    `);
    editable();
    remember();
    drawZones();
  });

  /* ================= security ================= */
  const security = () => ({ password: false, twoStep: true, ended: [], keys: 2, ...read().security });
  const setSecurity = (change) => { save({ security: { ...security(), ...change } }); drawSecurity(); };
  const SESSIONS = [["this", "هذا المتصفح (تجريبي)", "This browser (sample)"], ["phone", "هاتف تجريبي", "Sample phone"], ["tablet", "جهاز لوحي تجريبي", "Sample tablet"]];
  const rowOf = (words_) => $$("main section, #app section").find((section) => words_.test($("h2", section)?.textContent || ""));
  const drawSecurity = () => {
    const state = security();
    const password = $(".meta", rowOf(/كلمة المرور|^Password/) ?? document.createElement("div"));
    if (password) password.textContent = state.password ? t("آخر تغيير: اليوم", "Last changed: today") : t("آخر تغيير: 15 مايو 2024", "Last changed: 15 May 2024");
    const twoStep = rowOf(/التحقق بخطوتين|Two-step/);
    const badge = twoStep && $(".badge, .meta", twoStep);
    if (badge) badge.textContent = state.twoStep ? t("مفعل", "On") : t("متوقف", "Off");
    const sessions = $(".meta, .badge", rowOf(/الجلسات النشطة|Active sessions/) ?? document.createElement("div"));
    if (sessions) sessions.textContent = `${SESSIONS.length - state.ended.length} ${t("جلسات نشطة", "active sessions")}`;
    const keys = $(".meta, .badge", rowOf(/API/) ?? document.createElement("div"));
    if (keys) keys.textContent = `${state.keys} ${t("مفاتيح نشطة", "active keys")}`;
  };
  const passwordBox = (button) => {
    const { body, add } = dialog(t("تغيير كلمة المرور", "Change password"), button);
    make("p", t("تجريبي: لا تكتب كلمة مرورك الحقيقية. لا يُحفظ أي شيء تكتبه هنا.", "Sample only: do not type your real password. Nothing typed here is kept."), body, { margin: "0", fontWeight: "600" });
    const text = { autocomplete: "off", spellcheck: false };
    const current = labelled(body, t("كلمة المرور الحالية (تجريبية)", "Current password (sample)"), input("Sample-pass-1", { ...text, readOnly: true }));
    const next = labelled(body, t("كلمة مرور تجريبية جديدة", "New sample password"), input("", text));
    const again = labelled(body, t("أعد كتابتها", "Type it again"), input("", text));
    const error = make("p", "", body, { margin: "0", color: "#a51f42" });
    error.setAttribute("role", "alert");
    const suggest = make("button", t("استخدم كلمة تجريبية", "Use a sample password"), body, plain);
    suggest.addEventListener("click", () => { next.value = again.value = "Demo-pass-2026"; });
    add(t("إلغاء", "Cancel"));
    add(t("حفظ", "Save"), () => {
      const problem = next.value.length < 8 ? [next, "ثمانية أحرف على الأقل.", "Use at least 8 characters."]
        : !/\p{L}/u.test(next.value) || !/\d/.test(next.value) ? [next, "استخدم حروفًا وأرقامًا.", "Use letters and numbers."]
        : next.value === current.value ? [next, "اختر كلمة تختلف عن الحالية.", "Choose one that differs from the current one."]
        : again.value !== next.value ? [again, "الكلمتان غير متطابقتين.", "The two entries do not match."] : null;
      if (problem) { error.textContent = t(problem[1], problem[2]); problem[0].focus(); return false; }
      next.value = again.value = "";
      setSecurity({ password: true });
      say("تغيّرت كلمة المرور التجريبية.", "Sample password changed.");
    }, true);
    next.focus();
  };
  const twoStepBox = (button) => {
    const { body, add } = dialog(t("التحقق بخطوتين", "Two-step verification"), button);
    const row = make("div", null, body, { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" });
    make("span", t("طلب رمز عند تسجيل الدخول", "Ask for a code at sign-in"), row);
    const toggle = make("button", "", row, plain);
    toggle.setAttribute("role", "switch");
    const draw = () => {
      const on = security().twoStep;
      toggle.setAttribute("aria-checked", String(on));
      toggle.textContent = on ? t("مفعل", "On") : t("متوقف", "Off");
    };
    toggle.addEventListener("click", () => { setSecurity({ twoStep: !security().twoStep }); draw(); });
    draw();
    make("p", t("تجريبي: لا تُرسل أي رموز.", "Sample: no codes are sent."), body, { margin: "0" });
    add(t("تم", "Done"), null, true);
  };
  const sessionsBox = (button) => {
    const { body, add } = dialog(t("الجلسات النشطة", "Active sessions"), button);
    const list = make("ul", null, body, { listStyle: "none", margin: "0", padding: "0", display: "grid", gap: "8px" });
    const draw = () => {
      list.replaceChildren();
      for (const [id, ar, en] of SESSIONS.filter((s) => !security().ended.includes(s[0]))) {
        const item = make("li", null, list, { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", minHeight: "44px" });
        make("span", t(ar, en), item);
        if (id === "this") make("span", t("الحالية", "Current"), item);
        else {
          const end = make("button", t("إنهاء", "End"), item, plain);
          end.setAttribute("aria-label", `${t("إنهاء", "End")} ${t(ar, en)}`);
          end.addEventListener("click", () => { setSecurity({ ended: [...security().ended, id] }); draw(); $("button", body.parentElement)?.focus(); });
        }
      }
    };
    draw();
    add(t("إغلاق", "Close"), null, true);
  };
  const keysBox = (button) => {
    const { body, add } = dialog(t("مفاتيح API", "API keys"), button);
    make("p", t("مفاتيح تجريبية لا تعمل في أي مكان.", "Sample keys. They work nowhere."), body, { margin: "0" });
    const list = make("ul", null, body, { listStyle: "none", margin: "0", padding: "0", display: "grid", gap: "8px" });
    const draw = () => {
      list.replaceChildren();
      for (let n = 1; n <= security().keys; n++) {
        const item = make("li", null, list, { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" });
        make("bdi", `demo-key-••••-000${n}`, item);
        const revoke = make("button", t("إلغاء المفتاح", "Revoke"), item, plain);
        revoke.addEventListener("click", () => { setSecurity({ keys: security().keys - 1 }); draw(); });
      }
    };
    draw();
    add(t("إنشاء مفتاح تجريبي", "Create a sample key"), () => {
      if (security().keys < 5) { setSecurity({ keys: security().keys + 1 }); draw(); }
      return false;
    });
    add(t("إغلاق", "Close"), null, true);
  };
  const reportBox = (button) => {
    const { body, add } = dialog(t("تقرير الأمان (تجريبي)", "Security report (sample)"), button);
    const state = security();
    const list = make("ul", null, body, { margin: "0", paddingInlineStart: "20px" });
    make("li", state.password ? t("كلمة المرور: تغيّرت اليوم", "Password: changed today") : t("كلمة المرور: لا مشاكل", "Password: no issues"), list);
    make("li", state.twoStep ? t("التحقق بخطوتين: مفعل", "Two-step verification: on") : t("التحقق بخطوتين: متوقف، ننصح بتفعيله", "Two-step verification: off, turn it on"), list);
    make("li", `${t("الجلسات النشطة:", "Active sessions:")} ${SESSIONS.length - state.ended.length}`, list);
    add(t("إغلاق", "Close"), null, true);
  };
  for (const [text, box] of [
    [/تغيير كلمة المرور|^Change password/, passwordBox],
    [/إدارة التحقق|^Manage verification/, twoStepBox],
    [/^(عرض الجلسات|عرض جميع الجلسات|View sessions|View all sessions)/, sessionsBox],
    [/إدارة مفاتيح|^Manage API keys/, keysBox],
    [/عرض تقرير الأمان|^View security report/, reportBox],
  ]) rule("V044", "button", { text, see: "dialog.d-box[open]", run: box });
  rule("V044", "button", { text: [/^إعدادات التنبيهات/, /^Alert settings/], to: "V035" });
  rule("V044", "button", { text: both("تسجيل خروج من كل الأجهزة", "Sign out of all devices"), to: "W011",
    run: () => { save({ signedIn: false }); } });
  onEnter("V044", () => {
    note(".notice", "بيانات تجريبية: لا يتغير أي حساب حقيقي.", "Sample data: no real account changes.");
    for (const reason of $$(".reason")) reason.hidden = true;
    const [device, place] = $$(".login-line p");
    device.textContent = t("Chrome على Windows", "Chrome on Windows");
    place.textContent = t("الرياض، المملكة العربية السعودية", "Riyadh, Saudi Arabia");
    $(".status .meta").textContent = t("لا توجد مشكلات أمان خطيرة", "No serious security issues");
    rowOf(/التنبيهات|alerts/).querySelector(".badge").textContent = t("الإشعارات مفعلة", "Notifications on");
    foldMenu($("nav.side"));
    drawSecurity();
  });

  /* ================= appearance ================= */
  rule("V045", "#souqak-d-themes", { to: "V046" });
  onEnter("V045", () => {
    editable();
    const font = $("main select");
    if (font && font.options.length === 1) for (const name of ["Readex Pro", "Tajawal"]) font.add(new Option(name));
    note("#review-note", "جرّب اللون والخط. بيانات تجريبية.", "Try the color and font size. Sample data.");
    remember();
    addLink("souqak-d-themes", "اختيار القالب", "Choose a theme");
  });

  rule("V046", "main button", { text: both("عرض المتجر", "View store"), to: "W033" });
  /* Themes are kept by their place in the list, so both languages show the same one. */
  const themeAt = (button) => $$("main ul.themes > li").indexOf(button.closest("li"));
  const showTheme = () => {
    const current = $("#current-title")?.parentElement.querySelector("p");
    const name = $$("main ul.themes h3")[read().theme]?.textContent;
    if (current && name) current.textContent = name;
  };
  rule("V046", "main button", { text: [/^Preview /, /^معاينة /], to: "V047", run: (button) => { save({ preview: themeAt(button) }); } });
  rule("V046", "main button", { text: [/^Activate /, /^تفعيل /], see: "#souqak-d-say", run: (button) => {
    save({ theme: themeAt(button) });
    showTheme();
    say("فُعّل القالب في هذا العرض التجريبي.", "Theme activated in this demo.");
  } });
  rule("V046", "#souqak-d-colors", { to: "V045" });
  onEnter("V046", () => {
    note("#review-note", "بيانات تجريبية.", "Sample data.");
    showTheme();
    addLink("souqak-d-colors", "الألوان والخطوط", "Colors and fonts");
  });

  rule("V047", "button.back", { to: "V046" });
  rule("V047", "button.view", { to: "W033" });
  rule("V047", "button.save", { to: "V046", run: () => {
    save({ theme: read().preview ?? 0 });
    flash("حُفظ القالب في هذا العرض التجريبي.", "Theme saved in this demo.");
  } });
  onEnter("V047", () => {
    for (const item of $$(".reasons li")) item.hidden = true;
    /* The frame ends with its picture, 1878 by 1432. */
    style(`
      .action { border-color: #7444a4; color: #7444a4; }
      .action.save { background: #7444a4; color: #fff; }
      .back { color: #1f242e; }
      main { height: auto; }
      .preview { padding-bottom: 0; }
      .frame { flex: none; aspect-ratio: 1878 / 1432; }
      .frame > .store { height: 100%; }
    `);
  });

  /* ================= store settings ================= */
  const places = {
    country: [["المملكة العربية السعودية", "Saudi Arabia"], ["الإمارات العربية المتحدة", "United Arab Emirates"], ["الكويت", "Kuwait"]],
    city: [["الرياض", "Riyadh"], ["جدة", "Jeddah"], ["الدمام", "Dammam"]],
  };
  const showPlace = (id) => {
    const index = read().places?.[id];
    const label = $(`#${id} span`);
    if (label && index !== undefined) label.textContent = pick(places[id][index]);
  };
  rule("V048", "#country, #city", { see: "#d-menu", run: (button) => {
    menu(button, places[button.id].map((place, index) => [pick(place), () => {
      save({ places: { ...read().places, [button.id]: index } });
      showPlace(button.id);
    }]));
  } });
  rule("V048", "main button", { text: both("نسخ رابط المتجر", "Copy store link"), see: "#souqak-d-say", run: () => {
    const link = $("#store-link").value;
    say(`رابط المتجر التجريبي: ${link}`, `Sample store link: ${link}`);
    navigator.clipboard?.writeText(link).then(() => say("نُسخ رابط المتجر.", "Store link copied."), () => {});
  } });
  rule("V048", "main button", { text: [/^تغيير الشعار/, /^Change logo/], see: ".d-files li", run: (button) => uploads(button, false, "sample-logo.png", "18 KB") });
  rule("V048", "main button", { text: [/^تغيير صورة الغلاف/, /^Change cover image/], see: ".d-files li", run: (button) => uploads(button, false, "sample-cover.png", "96 KB") });
  rule("V048", "#souqak-d-verify", { to: "V050" });
  rule("V048", "#souqak-d-invest", { to: "V052" });
  onEnter("V048", () => {
    note("#review-note", "بيانات تجريبية: تبقى التغييرات في هذا المتصفح.", "Sample data: changes stay in this browser.");
    editable();
    remember();
    showPlace("country");
    showPlace("city");
    addLink("souqak-d-verify", "توثيق المتجر", "Verify your store");
    addLink("souqak-d-invest", "الملف الاستثماري", "Investment profile");
  });

  /* ================= plans and payment ================= */
  const PLANS = [
    { name: ["الأساسية", "Basic"], month: 0, text: ["باقة مجانية للمشاريع الصغيرة.", "A free plan for small projects."] },
    { name: ["الاحترافية", "Professional"], month: 299, text: ["حلول متكاملة للمتجر مع الشحن والتحليلات.", "A complete store solution with shipping and analytics tools."] },
    { name: ["المؤسسية", "Enterprise"], month: 399, text: ["باقة مخصصة للشركات ذات المتطلبات المتقدمة.", "A dedicated plan for company needs and advanced requirements."] },
  ];
  const NUMBERS = {
    bank: ["SA00 0000 0000 0000 0000 0000", ["حساب بنكي تجريبي", "Sample bank account"], ["حساب بنكي:", "Bank account:"], "**** **** 0000"],
    card: ["0000 0000 0000 0000", ["بطاقة تجريبية", "Sample card"], ["بطاقة:", "Card:"], "**** **** 0000"],
    wallet: ["000-000-0000", ["محفظة تجريبية", "Sample wallet"], ["محفظة إلكترونية:", "E-wallet:"], "**** **** 0000"],
  };
  const money = (amount) => new Intl.NumberFormat("en", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount);
  const amount = (plan, billing) => (billing === "year" ? Math.round(PLANS[plan].month * 12 * 80) / 100 : PLANS[plan].month);
  const cost = (plan, billing) => t(`${money(amount(plan, billing))} ر.س`, `SAR ${money(amount(plan, billing))}`);
  const per = (billing) => (billing === "year" ? t("سنويًا", "a year") : t("شهريًا", "a month"));
  let templates = null;
  const plans = () => ({ plan: 2, billing: "month", renew: true, ...read().plans });
  const setPlans = (change) => { save({ plans: { ...plans(), ...change } }); drawPlans(); };
  const accounts = () => read().accounts ?? { list: [{ id: 0, type: "bank" }, { id: 1, type: "card", expired: true }, { id: 2, type: "wallet" }], def: 0 };
  const setAccounts = (change) => { save({ accounts: { ...accounts(), ...change } }); drawAccounts(); };
  const accountName = (account) => (account.id < 3 ? templates.names[account.id] : `${pick(NUMBERS[account.type][1])} ${account.id - 2}`);
  /* The picture goes with the account, not with its place in the list. A bank keeps the drawn bank icon. */
  const LOGOS = { 1: "mastercard", 2: "vodafone" };
  const accountTile = (account) => {
    const tile = templates.tiles[account.type].cloneNode(true);
    const logo = LOGOS[account.id] ?? (account.type === "card" ? "visa" : "");
    if (logo) tile.dataset.logo = logo;
    return tile;
  };
  const plansSection = () => $('section[aria-labelledby="plans-title"]');
  const drawPlans = () => {
    const state = plans();
    $$('[aria-pressed]', plansSection()).forEach((button, i) => button.setAttribute("aria-pressed", String((i === 1) === (state.billing === "year"))));
    $$(":scope > ul > li", plansSection()).forEach((card, i) => {
      const button = $("button", card);
      const current = i === state.plan;
      if (PLANS[i].month) {
        const [value, renews] = $$(":scope > p", card).slice(1);
        value.textContent = cost(i, state.billing);
        renews.textContent = state.billing === "year" ? t("يتجدد تلقائيًا كل سنة", "Renews automatically each year") : t("يتجدد تلقائيًا كل شهر", "Renews automatically each month");
      }
      button.toggleAttribute("data-current", current);
      button.classList.toggle("isCurrent", current);
      if (current) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
      button.textContent = current ? t("الباقة الحالية", "Current plan") : t("اشترك الآن", "Subscribe now");
      button.setAttribute("aria-label", current ? t("الباقة الحالية", "Current plan") : `${t("اشترك الآن - الباقة", "Subscribe now -")} ${pick(PLANS[i].name)}`);
    });
    const banner = $('section[aria-labelledby="current-title"]');
    $("#current-title").textContent = t(`أنت مشترك في الباقة ${pick(PLANS[state.plan].name)}.`, `You are on the ${PLANS[state.plan].name[1]} plan.`);
    const [text, value] = [$("#current-title").nextElementSibling, $$("p", banner).pop()];
    text.textContent = pick(PLANS[state.plan].text);
    value.textContent = PLANS[state.plan].month ? cost(state.plan, state.billing) : t("مجانية", "Free");
    const date = $("p", banner);
    date.firstChild.textContent = !PLANS[state.plan].month ? t("لا يوجد تجديد:", "No renewal:") : state.renew ? t("تاريخ التجديد القادم:", "Next renewal date:") : t("ينتهي الاشتراك في:", "Subscription ends on:");
  };
  const drawAccounts = () => {
    const state = accounts();
    const list = $('section[aria-labelledby="accounts-title"] ul');
    list.replaceChildren();
    for (const account of state.list) {
      const item = templates.item.cloneNode(true);
      item.dataset.account = account.id;
      const name = accountName(account);
      $(".tile", item).replaceWith(accountTile(account));
      $("h3", item).textContent = name;
      const line = $("h3", item).nextElementSibling;
      line.textContent = account.expired ? t("انتهت البطاقة 01/26", "Card expired 01/26") : `${pick(NUMBERS[account.type][2])} ${NUMBERS[account.type][3]}`;
      for (const old of $$(":scope > span:not(:first-child), :scope > button", item)) old.remove();
      if (account.id === state.def) item.append(templates.chip.cloneNode(true));
      else if (account.expired) item.append(templates.expired.cloneNode(true));
      else item.append(templates.link.cloneNode(true));
      const kebab = templates.kebab.cloneNode(true);
      kebab.setAttribute("aria-label", `${t("خيارات", "Options for")} ${name}`);
      item.append(kebab);
      list.append(item);
    }
    const chosen_ = state.list.find((account) => account.id === state.def);
    const box = $(".defaultAccount") ?? $('section[aria-labelledby="payout-title"] h3').parentElement;
    $(".tile", box)?.replaceWith(accountTile(chosen_));
    $("h3", box).textContent = accountName(chosen_);
    $("h3", box).nextElementSibling.textContent = `${pick(NUMBERS[chosen_.type][2])} ${NUMBERS[chosen_.type][3]}`;
    const iban = $(".iban", box);
    if (iban) iban.hidden = chosen_.type !== "bank";
  };
  rule("V049", 'section[aria-labelledby="plans-title"] [aria-pressed]', { see: "main [aria-pressed=true]", run: (button) => {
    setPlans({ billing: $$('[aria-pressed]', plansSection()).indexOf(button) ? "year" : "month" });
  } });
  rule("V049", 'section[aria-labelledby="plans-title"] li button:not([data-current])', { see: "dialog.d-box[open]", run: (button) => {
    const index = $$(":scope > ul > li", plansSection()).indexOf(button.closest("li"));
    const { billing } = plans();
    const { body, add } = dialog(`${t("الاشتراك في الباقة", "Subscribe to")} ${pick(PLANS[index].name)}${t("؟", "?")}`, button);
    make("p", PLANS[index].month ? `${cost(index, billing)} ${per(billing)}` : t("مجانية", "Free"), body, { margin: "0" });
    make("p", t("تجريبي: لا تُجرى أي دفعة.", "Sample: no payment is made."), body, { margin: "0" });
    add(t("إلغاء", "Cancel"));
    add(t("تأكيد الاشتراك", "Confirm subscription"), () => {
      setPlans({ plan: index, renew: true });
      say("تغيّرت الباقة في هذا العرض التجريبي.", "Plan changed in this demo.");
    }, true);
  } });
  rule("V049", 'section[aria-labelledby="current-title"] button', { see: "#d-menu", run: (button) => {
    const { renew } = plans();
    menu(button, [[renew ? t("إيقاف التجديد التلقائي", "Turn off automatic renewal") : t("تشغيل التجديد التلقائي", "Turn on automatic renewal"), () => setPlans({ renew: !renew })]]);
  } });
  rule("V049", 'section[aria-labelledby="accounts-title"] button.add', { see: "dialog.d-box[open]", run: (button) => {
    const { body, add } = dialog(t("إضافة حساب جديد", "Add new account"), button);
    const type = labelled(body, t("نوع الحساب", "Account type"), select(Object.entries(NUMBERS).map(([key, item]) => [key, pick(item[1])])));
    const number = labelled(body, t("رقم تجريبي (غير قابل للتعديل)", "Sample number (cannot be edited)"), input(NUMBERS.bank[0], { readOnly: true, dir: "ltr" }));
    type.addEventListener("change", () => { number.value = NUMBERS[type.value][0]; });
    make("p", t("لا تُدخل أي رقم حقيقي. هذا عرض تجريبي.", "Never enter a real number. This is a demo."), body, { margin: "0" });
    add(t("إلغاء", "Cancel"));
    add(t("إضافة", "Add"), () => {
      const state = accounts();
      setAccounts({ list: [...state.list, { id: Math.max(2, ...state.list.map((a) => a.id)) + 1, type: type.value }] });
      say("أُضيف الحساب التجريبي.", "Sample account added.");
    }, true);
  } });
  rule("V049", 'section[aria-labelledby="accounts-title"] li button.link', { see: 'section[aria-labelledby="accounts-title"]', run: (button) => {
    const id = Number(button.closest("li").dataset.account);
    setAccounts({ def: id });
    $(`li[data-account="${id}"] button`)?.focus();
    say("تغيّر الحساب الافتراضي.", "Default account changed.");
  } });
  rule("V049", 'section[aria-labelledby="accounts-title"] li button.kebab', { see: "#d-menu", run: (button) => {
    const id = Number(button.closest("li").dataset.account);
    const state = accounts();
    const account = state.list.find((item) => item.id === id);
    const actions = [];
    if (id !== state.def && !account.expired) actions.push([t("تعيين كافتراضي", "Set as default"), () => setAccounts({ def: id })]);
    if (id !== state.def) actions.push([t("إزالة", "Remove"), () => askDelete(`${t("إزالة", "Remove")} ${accountName(account)}${t("؟", "?")}`, () => {
      setAccounts({ list: accounts().list.filter((item) => item.id !== id) });
    }, button)]);
    else actions.push([t("الحساب الافتراضي لا يُزال", "The default account cannot be removed"), () => {}]);
    menu(button, actions);
  } });
  rule("V049", "button.change", { see: "dialog.d-box[open]", run: (button) => {
    const state = accounts();
    const { body, add } = dialog(t("تغيير الحساب الافتراضي", "Change default account"), button);
    const choice = labelled(body, t("الحساب", "Account"), select(state.list.filter((a) => !a.expired).map((a) => [a.id, accountName(a)]), state.def));
    add(t("إلغاء", "Cancel"));
    add(t("حفظ", "Save"), () => { setAccounts({ def: Number(choice.value) }); say("تغيّر الحساب الافتراضي.", "Default account changed."); }, true);
  } });
  rule("V049", "main [role=switch]", { run: flip, see: "main [role=switch]" });
  rule("V049", "main button", { text: [/^عرض جميع التحويلات/, /^View all transfers/], to: "V018" });
  onEnter("V049", () => {
    note("#review-note", "بيانات تجريبية. لا تُجرى أي دفعة.", "Sample data. No payment is made.");
    /* The page draws its switch in the "on" state only, with the knob on the right in both languages. */
    style("main .auto .switch[aria-checked=false] { justify-content: flex-start; } [dir=rtl] main .auto .switch[aria-checked=false] { justify-content: flex-end; } .switch[aria-checked=false]::before { background: #c4c8d2; }");
    for (const why of $$("main .why")) why.hidden = true;
    editable();
    remember();
    const items_ = $$('section[aria-labelledby="accounts-title"] li');
    if (items_.length < 3) return;
    templates = {
      names: items_.map((item) => $("h3", item).textContent),
      item: items_[0].cloneNode(true),
      tiles: Object.fromEntries(["bank", "card", "wallet"].map((type, i) => [type, $(".tile", items_[i]).cloneNode(true)])),
      chip: $(".chip", items_[0]).cloneNode(true),
      expired: $(".expired", items_[1]).cloneNode(true),
      link: $(".link", items_[2]).cloneNode(true),
      kebab: $(".kebab", items_[2]).cloneNode(true),
    };
    for (const element of [templates.link, templates.kebab]) for (const name of ["aria-disabled", "aria-describedby"]) element.removeAttribute(name);
    drawPlans();
    drawAccounts();
  });

  /* ================= verification and investment ================= */
  rule("V050", "#logo-upload", { see: ".d-files li", run: (button) => uploads(button, false, "sample-logo.png", "18 KB") });
  rule("V050", "#cover-upload", { see: ".d-files li", run: (button) => uploads(button, false, "sample-cover.png", "96 KB") });
  rule("V050", "main button", { text: [/^التالي/, /^Next/], to: "V051",
    setup: [fill("#store-name", "Sample store"), fill("#store-link", "sample-store")],
    run: () => need("#store-name", "اكتب اسم المتجر أولًا.", "Enter the store name first.")
      && need("#store-link", "اكتب رابط المتجر أولًا.", "Enter the store link first."),
  });
  onEnter("V050", () => {
    editable();
    note("#review-note", "استخدم بيانات تجريبية. لا يُرسل أي شيء.", "Use made-up details. Nothing is sent.");
    remember();
  });

  rule("V051", "main button", { text: [/^رجوع/, /^العودة/, /^Back/], to: "V050" });
  rule("V051", "main button", { text: both("إرسال الطلب", "Send request"), to: "V048", run: () => {
    save({ verification: "sent" });
    flash("أُرسل طلب التوثيق في هذا العرض التجريبي. لم يُرفع أي ملف.", "Verification request sent in this demo. No file was uploaded.");
  } });
  rule("V051", "main button", { text: [/انقر للتصفح/, /click to browse/], see: "main ul li:nth-child(3)", run: (button) => {
    const list = $("main ul");
    if (list.children.length >= 8) { say("الحد الأقصى 8 ملفات تجريبية.", "Eight sample files at most."); return; }
    const row = $("li:last-child", list)?.cloneNode(true) ?? make("li");
    const name = `sample-document-${list.children.length + 1}.pdf`;
    if (!row.firstChild) make("strong", name, row);
    else $("strong", row).textContent = name;
    for (const old of $$("button", row)) {
      old.setAttribute("aria-label", `${/^(تنزيل|Download)/.test(old.getAttribute("aria-label")) ? t("تنزيل", "Download") : t("حذف", "Delete")}: ${name}`);
      old.removeAttribute("aria-disabled");
      old.removeAttribute("aria-describedby");
    }
    const bar = make("progress", null, $("strong", row).closest("div") ?? row, { display: "block", width: "100%", accentColor: PURPLE });
    bar.max = 100;
    bar.value = 0;
    bar.setAttribute("aria-label", `${t("تقدم رفع ملف تجريبي", "Sample upload progress")} ${name}`);
    const timer = setInterval(() => { bar.value += 25; if (bar.value >= 100) clearInterval(timer); }, 120);
    list.append(row);
    say("أُضيف ملف تجريبي. لا تُفتح ملفاتك.", "A sample file was added. Your own files are not opened.");
    button.focus();
  } });
  rule("V051", "main li button", { text: [/^تنزيل/, /^Download/], see: "#souqak-d-say", run: () => {
    const link = make("a", "", document.body);
    link.href = URL.createObjectURL(new Blob(["Souqak demo sample file. It holds no real data.\n"], { type: "text/plain" }));
    link.download = "souqak-sample.txt";
    link.dataset.own = "";
    link.click();
    link.remove();
    say("نُزّل ملف نصي تجريبي.", "A sample text file was downloaded.");
  } });
  rule("V051", "main li button", { text: [/^حذف/, /^Delete/], run: (button) => { button.closest("li").remove(); }, see: "main" });
  onEnter("V051", () => note("#review-note", "ملفات تجريبية. لا يُرفع أي ملف.", "Sample files. Nothing is uploaded."));

  /* Investment share: the page draws the slider with fixed CSS, so its position is set here. */
  const showShare = (percent) => {
    const slider = $(".slider");
    const at = Math.round((percent / 49) * 100);
    slider.setAttribute("aria-valuenow", percent);
    slider.setAttribute("aria-valuetext", `${percent}%`);
    $("span", slider).style.insetInlineStart = `calc(${at}% - 12px)`;
    const sheet = document.styleSheets[0];
    if (showShare.rule !== undefined) sheet.deleteRule(showShare.rule);
    showShare.rule = sheet.insertRule(`.slider::after { width: ${100 - at}% !important; }`, sheet.cssRules.length);
  };
  const setShare = (percent) => {
    const next = Math.max(0, Math.min(49, Math.round(percent)));
    showShare(next);
    const box = $("#d-share");
    if (box) box.value = `${next}%`;
    save({ share: next });
  };
  rule("V052", ".slider", { see: "#d-share", run: (slider, demo_, event) => {
    const box = slider.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    setShare(49 * (document.documentElement.dir === "rtl" ? 1 - x : x));
    slider.focus();
  } });
  const GOALS = [["التوسع في المنتجات", "Expand the product range"], ["تطوير التسويق", "Grow marketing"], ["زيادة المخزون", "Build up stock"]];
  const showGoal = () => {
    const index = read().goal;
    if (index !== undefined) $("#goal span").textContent = pick(GOALS[index]);
  };
  rule("V052", "#goal", { see: "#d-menu", run: (button) => {
    menu(button, GOALS.map((goal, index) => [pick(goal), () => { save({ goal: index }); showGoal(); }]));
  } });
  rule("V052", "main [role=switch]", { run: flip, see: "main [role=switch]" });
  onEnter("V052", () => {
    note("#r-info", "جرّب الحقول. القيم أمثلة.", "Try the fields. The values are examples.");
    note("#r-share", "نسبة تجريبية، لا تُنشر.", "Sample share. Nothing is offered.");
    /* The page draws its switch in the "on" state only, with the knob on the right in both languages. */
    style(".switch[aria-checked=true] span { background: #7444a4; } .switch[aria-checked=false] span { background: #c4c8d2; justify-content: flex-end; } [dir=ltr] .switch[aria-checked=false] span { justify-content: flex-start; }");
    const share = $('main input[value*="%"]');
    if (share) { share.id = "d-share"; share.inputMode = "numeric"; }
    editable();
    const target = $("#amount");
    if (target) { target.value = "50,000"; target.inputMode = "decimal"; }
    remember();
    showGoal();
    const slider = $(".slider");
    if (!slider) return;
    slider.removeAttribute("aria-disabled");
    slider.removeAttribute("aria-describedby");
    setShare(read().share ?? 25);
    share?.addEventListener("change", () => setShare(parseFloat(share.value) || 0));
    slider.addEventListener("keydown", (event) => {
      const rtl = document.documentElement.dir === "rtl";
      const move = { ArrowUp: 1, ArrowDown: -1, ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, PageUp: 5, PageDown: -5, Home: -49, End: 49 }[event.key];
      if (move === undefined) return;
      event.preventDefault();
      setShare(Number(slider.getAttribute("aria-valuenow")) + move);
    });
  });

  /* ================= products ================= */
  const CATS = [["أجهزة الكمبيوتر", "Computers"], ["الإلكترونيات", "Electronics"], ["أجهزة منزلية", "Home appliances"], ["ملابس رجالية", "Men's clothing"], ["ملابس حريمي", "Women's clothing"], ["ألعاب الفيديو", "Video games"], ["مستلزمات الحيوانات الأليفة", "Pet supplies"], ["الساعات", "Watches"]];
  /* The product form offers watches; the list page does not know them. */
  const WATCHES = CATS.length;
  const categoryOf = (product) => pick(CATS[product.cat - 1]);
  const P_STATUS = { on: ["منشور", "Published"], off: ["غير منشور", "Not published"], out: ["نفد المخزون", "Out of stock"] };
  const moreProducts = [
    ["ساعة رياضية تجريبية", "Sample sports watch", 320, WATCHES, "12", "on"], ["مصباح مكتب تجريبي", "Sample desk lamp", 85, 3, "40", "on"],
    ["قميص قطني تجريبي", "Sample cotton shirt", 60, 4, "25", "off"], ["حقيبة يد تجريبية", "Sample handbag", 140, 5, "07", "on"],
    ["ذراع تحكم تجريبية", "Sample controller", 180, 6, "00", "out"], ["طوق للقطط تجريبي", "Sample cat collar", 25, 7, "90", "on"],
    ["لوحة رسم تجريبية", "Sample drawing tablet", 410, 1, "09", "on"],
  ].map(([ar, en, price_, cat, stock, status], i) => ({ key: String(847391 - i), sku: `DEMO-${201 + i}`, name: [ar, en], price: price_, cat, stock, status, shown: status === "on" }));
  const store = () => ({ added: [], edits: {}, deleted: [], ...read().products });
  const setStore = (change) => save({ products: { ...store(), ...change } });
  /* The list page draws the numbers 847392 to 847398. New ones go on from there, and a deleted number is not used again. */
  const nextKey = () => String(847399 + store().added.length);
  const nextSku = (state) => `DEMO-${301 + state.added.length}`;
  /* The seven rows the list page draws, read once from its own table. */
  let rowTemplate = null;
  let originals = [];
  const readRows = () => {
    const rows = $$("main [data-rows] > tr");
    if (!rows.length) return;
    $(".filters select[data-filter=cat]")?.add(new Option(pick(CATS[WATCHES - 1]), WATCHES));
    rowTemplate = rows[0].cloneNode(true);
    originals = rows.map((row) => {
      const tags = JSON.parse(row.dataset.tags);
      const name = $$(".c-name .cut", row).pop().textContent;
      return { key: row.dataset.key, sku: $("small", row).textContent.replace("SKU: ", ""), name: [name, name], price: Number($(".c-price bdi", row).textContent), cat: tags.cat, stock: $(".c-stock bdi", row).textContent, status: tags.status, shown: $("[data-shown]", row).checked };
    });
    save({ originals: { ...read().originals, [demo.lang]: originals } });
  };
  /* Frames that do not draw the list use the rows read earlier, or these. */
  const known = () => originals.length ? originals : read().originals?.[demo.lang]
    ?? [{ key: "847392", sku: "sw-987654", name: ["لوحة مفاتيح ميكانيكية للألعاب HyperX", "HyperX mechanical gaming keyboard"], price: 220, cat: 1, stock: "15", status: "off", shown: true }];
  const products = () => {
    const state = store();
    return [...state.added, ...known(), ...moreProducts]
      .filter((product) => !state.deleted.includes(product.key))
      .map((product) => ({ ...product, ...state.edits[product.key] }));
  };
  const productOf = (key) => products().find((product) => product.key === key);
  const productName = (product) => pick(product.name);
  const change = (key, patch) => setStore({ edits: { ...store().edits, [key]: { ...store().edits[key], ...patch } } });
  const removeProducts = (keys) => setStore({ deleted: [...store().deleted, ...keys] });
  const startEdit = (key) => {
    const product = productOf(key);
    save({ draft: { key, name: productName(product), price: product.price, stock: product.stock, cat: product.cat, status: product.status, title: product.about, options: product.options, dropped: product.dropped } });
  };
  /* A product made with the form never wears another product's picture: a watch gets the watch, the rest an empty box (art/vendor-2.json). */
  const setPicture = (box, product) => {
    const kind = product.cat === WATCHES ? "watch" : product.made ? "none" : "";
    if (!box || !kind) return;
    const fresh = make("span");
    fresh.className = box.className;
    fresh.dataset.picture = kind;
    box.replaceWith(fresh);
  };

  const paging = { page: 1, size: 10 };
  const paginate = () => {
    const pager = $(".pager");
    if (!pager) return;
    const rows = $$("main [data-rows] > tr");
    const matchingRows = rows.filter((row) => !row.hidden);
    const pages = Math.max(1, Math.ceil(matchingRows.length / paging.size));
    paging.page = Math.min(paging.page, pages);
    const from = (paging.page - 1) * paging.size;
    for (const row of rows) row.style.display = "";
    matchingRows.forEach((row, index) => { if (index < from || index >= from + paging.size) row.style.display = "none"; });
    const last = Math.min(from + paging.size, matchingRows.length);
    $("p", pager).textContent = t(`عرض ${matchingRows.length ? from + 1 : 0} إلى ${last} من ${matchingRows.length} ${matchingRows.length >= 3 && matchingRows.length <= 10 ? "نتائج" : "نتيجة"}`, `Showing ${matchingRows.length ? from + 1 : 0} to ${last} of ${matchingRows.length} ${matchingRows.length === 1 ? "result" : "results"}`);
    const nav = $("nav", pager);
    const steps = $$("button.step", nav);
    $$("button.num, .dots", nav).forEach((element) => element.remove());
    for (const [button, page, off] of [[steps[0], paging.page - 1, paging.page === 1], [steps[1], paging.page + 1, paging.page === pages]]) {
      button.dataset.page = page;
      button.disabled = off;
      button.removeAttribute("aria-describedby");
    }
    for (let page = 1; page <= pages; page++) {
      const button = make("button", String(page));
      button.className = "num";
      button.dataset.page = page;
      button.setAttribute("aria-label", `${t("صفحة", "Page")} ${page}`);
      if (page === paging.page) button.setAttribute("aria-current", "page");
      steps[1].before(button);
    }
    const picked = $$("main [data-rows] > tr:not([hidden]) [data-one]:checked").length;
    const count = $("#picked");
    if (count) count.textContent = t(`${picked} محدد`, `${picked} selected`);
  };
  const drawRows = () => {
    const body = $("main [data-rows]");
    if (!body || !rowTemplate) return;
    body.replaceChildren();
    for (const product of products()) {
      const row = rowTemplate.cloneNode(true);
      const name = productName(product);
      row.dataset.key = product.key;
      row.dataset.name = `${product.name.join(" ")} ${product.sku}`;
      row.dataset.tags = JSON.stringify({ cat: product.cat, status: product.status, stock: product.status !== "out" });
      setPicture($(".who .pic", row), product);
      const titles = $$(".c-name .cut", row);
      const title = titles.pop();
      titles.forEach((extra_) => extra_.remove());
      title.className = "cut";
      title.textContent = name;
      title.title = name;
      $("small bdi, small", row).textContent = `SKU: ${product.sku}`;
      $(".c-price bdi", row).textContent = product.price;
      $(".c-cat .cut", row).textContent = categoryOf(product);
      $(".c-cat .cut", row).title = categoryOf(product);
      $(".c-stock bdi", row).textContent = product.stock;
      const pill = $(".c-status .pill", row);
      pill.className = `pill pill-${product.status}`;
      pill.textContent = pick(P_STATUS[product.status]);
      $("[data-one]", row).setAttribute("aria-label", `${t("اختيار", "Select")}: ${name}`);
      $("[data-shown]", row).checked = product.shown;
      $("[data-shown]", row).setAttribute("aria-label", `${t("إظهار في المتجر", "Show in the store")}: ${name}`);
      for (const [selector, act, label] of [[".act:not([data-view], .dots)", "edit", t("تعديل", "Edit")], ["[data-view]", "view", t("عرض التفاصيل", "View details")], [".act.dots", "more", t("المزيد", "More")]]) {
        const button = $(selector, row);
        button.dataset.act = act;
        button.disabled = false;
        button.removeAttribute("aria-describedby");
        button.setAttribute("aria-label", `${label}: ${name}`);
      }
      body.append(row);
    }
    window.Lists.apply();
    paginate();
  };
  const publish = (keys, on) => {
    for (const key of keys) {
      const product = productOf(key);
      change(key, { shown: on, status: product.status === "out" ? "out" : on ? "on" : "off" });
    }
  };
  const view = (key) => { save({ target: key }); };
  const keyOf = (element) => element.closest("tr").dataset.key;

  /* The list's own handlers know only its seven rows, so this file answers for the whole table. */
  const takeOver = () => {
    document.addEventListener("change", (event) => {
      const element = event.target;
      if (!(element instanceof Element) || !element.closest("main")) return;
      if (element.matches("[data-shown]")) {
        const key = keyOf(element);
        event.stopImmediatePropagation();
        publish([key], element.checked);
        const shownNow = element.checked;
        drawRows();
        $(`tr[data-key="${key}"] [data-shown]`)?.focus();
        say(shownNow ? "يظهر في المتجر." : "مخفي عن المتجر.", shownNow ? "Shown in the store." : "Hidden from the store.");
      } else if (element.matches("#all")) {
        event.stopImmediatePropagation();
        for (const row of $$("main [data-rows] > tr")) $("[data-one]", row).checked = element.checked && !row.hidden && row.style.display !== "none";
        paginate();
      } else if (element.matches("[data-one]")) {
        event.stopImmediatePropagation();
        paginate();
      }
    }, true);
    for (const type of ["input", "change"]) document.addEventListener(type, (event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".filters")) return;
      paging.page = 1;
      for (const box of $$("main [data-rows] [data-one]")) box.checked = false;
      $("#all").checked = false;
      setTimeout(paginate, 0);
    });
  };

  rule("V056", "tr[data-key] button[data-view]", { to: "V054", run: (button) => view(keyOf(button)) });
  const productReview = () => new URLSearchParams(location.search).get("review") === "product";
  const normalProductDemo = () => !productReview();
  const draftKey = () => productReview() ? "productReviewDraft" : "draft";
  rule("V056", "tr[data-key] button[data-act=edit]", { to: "V057", when: normalProductDemo, run: (button) => startEdit(keyOf(button)) });
  rule("V056", "tr[data-key] button[data-act=more]", { see: "#d-menu", run: (button) => {
    const key = keyOf(button);
    const product = productOf(key);
    menu(button, [
      [t("عرض التفاصيل", "View details"), () => { view(key); demo.go("V054"); }],
      [t("تعديل", "Edit"), () => { startEdit(key); demo.go("V057"); }],
      [t("نسخ المنتج", "Duplicate"), () => {
        const copy = { ...product, key: nextKey(), sku: `${product.sku}-2`, name: [`${product.name[0]} (نسخة)`, `${product.name[1]} (copy)`], status: "off", shown: false };
        setStore({ added: [copy, ...store().added] });
        paging.page = 1;
        drawRows();
        say("أُنشئت نسخة غير منشورة.", "An unpublished copy was made.");
      }],
      [product.shown ? t("إخفاء", "Hide") : t("نشر", "Publish"), () => { publish([key], !product.shown); drawRows(); $(`tr[data-key="${key}"] [data-act=more]`)?.focus(); }],
      [t("حذف", "Delete"), () => askDelete(t("حذف هذا المنتج؟", "Delete this product?"), () => {
        removeProducts([key]);
        drawRows();
        say("حُذف المنتج من هذا العرض التجريبي.", "Product deleted in this demo.");
        setTimeout(() => $("a.btn.main")?.focus(), 0);
      }, button)],
    ]);
  } });
  rule("V056", "[data-bulk]", { see: "#souqak-d-say, dialog.d-box[open]", run: (button) => {
    const keys = $$("main [data-rows] [data-one]:checked").map(keyOf);
    if (!keys.length) { say("اختر منتجًا واحدًا على الأقل أولًا.", "Select at least one product first."); return; }
    if (button.dataset.bulk === "del") {
      const n = keys.length;
      const many = n === 1 ? "حذف منتج واحد؟" : n === 2 ? "حذف منتجين؟" : `حذف ${n} ${n <= 10 ? "منتجات" : "منتجًا"}؟`;
      askDelete(t(many, `Delete ${n} ${n === 1 ? "product" : "products"}?`), () => {
        removeProducts(keys);
        $("#all").checked = false;
        drawRows();
        say(`حُذف من هذا العرض: ${keys.length}`, `Deleted in this demo: ${keys.length}`);
      }, button);
      return;
    }
    const on = button.dataset.bulk === "on";
    publish(keys, on);
    $("#all").checked = false;
    drawRows();
    say(on ? `نُشر: ${keys.length}` : `أُخفي: ${keys.length}`, on ? `Published: ${keys.length}` : `Hidden: ${keys.length}`);
  } });
  rule("V056", ".pager button[data-page]:not([aria-current]):not(:disabled)", { see: ".pager [aria-current]", run: (button) => {
    paging.page = Number(button.dataset.page);
    paginate();
    $(".pager [aria-current]")?.focus();
  } });
  rule("V056", "a.btn.main", { to: "V057", run: () => { save({ [draftKey()]: null }); } });
  onEnter("V056", () => {
    readRows();
    for (const element of $$("#row-note, #pager-note")) element.hidden = true;
    const size = $(".pager select");
    if (size) {
      size.disabled = false;
      size.removeAttribute("aria-describedby");
      size.replaceChildren(new Option("10", "10"), new Option("20", "20"));
      size.addEventListener("change", () => { paging.size = Number(size.value); paging.page = 1; paginate(); });
    }
    takeOver();
    drawRows();
  });

  /* Product drawer. It shows the product that was chosen. */
  rule("V054", ".drawer-x", { to: "V056" });
  rule("V054", ".drawer [data-del]", { to: "V055", run: () => { save({ target: read().target ?? "847392" }); } });
  rule("V054", ".drawer footer button.main, .drawer button.pen", { to: "V057", run: () => startEdit(read().target ?? "847392") });
  onEnter("V054", () => {
    readRows();
    const key = read().target ?? "847392";
    const product = productOf(key);
    for (const element of $$("#top-note, #foot-note, #row-note, #pager-note")) element.hidden = true;
    drawRows();
    /* The drawing shows its own values for the first product until it is changed. */
    if (!product || (key === "847392" && !store().edits[key])) return;
    const drawer = $(".drawer");
    if (!drawer) return;
    $("h3", drawer).textContent = productName(product);
    $(".sku", drawer).textContent = `SKU: ${product.sku}`;
    const badge = $(".p-top .badge", drawer);
    badge.className = `badge badge-${product.status}`;
    badge.textContent = pick(P_STATUS[product.status]);
    const facts = $$(".facts-2 dd", drawer);
    facts[0].textContent = t(`${product.price} ر.س`, `SAR ${product.price}`);
    facts[1].textContent = product.stock;
    facts[2].textContent = categoryOf(product);
    const code = $("header p bdi", drawer);
    if (code) code.textContent = `#${key}`;
    setPicture($(".p-pic > span", drawer), product);
    /* The description that was typed. */
    if (product.about !== undefined) {
      $(".about", drawer).textContent = product.about || t("لا يوجد وصف بعد.", "No description yet.");
      $("#read", drawer)?.remove();
    }
    /* Nobody has seen or bought a new product yet, in any period. The page's own numbers come first, then these. */
    if (store().added.some((added) => added.key === key)) {
      const none = () => $$("[data-stat] bdi", drawer).forEach((number_, index) => { number_.textContent = index === 2 ? "$ 0" : "0"; });
      none();
      $("select[data-filter=days]", drawer)?.addEventListener("change", none);
    }
  });

  rule("V055", "button.keep", { to: "V056" });
  rule("V055", "button.remove", { to: "V056", run: () => {
    removeProducts([read().target ?? "847392"]);
    save({ target: null });
    flash("حُذف المنتج من هذا العرض التجريبي.", "Product deleted in this demo.");
  } });
  onEnter("V055", () => {
    note("#review-note", "بيانات تجريبية.", "Sample data.");
    /* The drawn list behind the dialog carries a test name; show a normal one. */
    for (const [long, normal] of [["حذاء رياضي تجريبي باسم طويل جدًا لاختبار التفاف السطر", "حذاء رياضي تجريبي"], ["Sample running shoe with a very long name to test line wrapping", "Sample running shoe"]]) {
      swap(long, normal);
      for (const element of $$("[title], [aria-label]")) {
        for (const name of ["title", "aria-label"]) if (element.getAttribute(name)?.includes(long)) element.setAttribute(name, element.getAttribute(name).replace(long, normal));
      }
    }
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") demo.go("V056"); }, true);
  });

  /* Add or edit a product: V057 basics, V058 images, V061 price and options, V059 shipping, V060 published. */
  const nameField = "main input[data-placeholder=example]";
  const categoryField = "main select:has(option[value=watches])";
  const brandField = "main select:has(option[value=example])";
  const draft = () => read()[draftKey()] ?? {};
  const setDraft = (patch) => save({ [draftKey()]: { ...draft(), ...patch } });
  /* The design's own product. It stands for whatever is missing when a later step is opened on its own and saved. */
  const SAMPLE = { name: both("ساعة رجالية جلد فاخرة", "Luxury leather watch"), price: 849.99, stock: "25", cat: WATCHES };
  const keep = (status) => {
    const d = draft();
    const state = store();
    const before = d.key && productOf(d.key);
    const key = before ? d.key : nextKey();
    const same = before && (!d.name || pick(before.name) === d.name);
    const patch = { name: same ? before.name : d.name ? [d.name, d.name] : SAMPLE.name, price: d.price || SAMPLE.price, stock: d.stock || SAMPLE.stock, cat: d.cat || SAMPLE.cat,
      status, shown: status === "on", options: d.options, dropped: d.dropped, brand: d.brand, weight: d.weight };
    /* A product of the list page keeps its drawn description until somebody types one. */
    if (d.title || !before || before.about !== undefined) patch.about = d.title ?? "";
    if (before) change(key, patch);
    else setStore({ added: [{ key, sku: nextSku(state), made: true, ...patch }, ...state.added] });
    save({ target: key, draft: null, published: status === "on" ? key : null });
    if (status === "off") flash("حُفظت المسودة في هذا العرض التجريبي.", "Draft saved in this demo.");
  };
  /* Arabic pages write Arabic digits. */
  const digits = (text) => String(text).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace("٫", ".").replace(/[٬,]/g, "");
  const number = (text) => parseFloat(digits(text));
  const priceField = "#money-0";
  const readPrice = () => {
    const price = $(priceField), quantity = $("#qty");
    if (!price || !quantity) return;
    setDraft({ price: number(price.value) || 135, stock: String(Math.trunc(number(quantity.value)) || 0).padStart(2, "0") });
  };
  const notices = { V057: "#notice", V058: "#images-reason, #actions-reason", V061: "#actions-reason", V059: "#note-actions" };
  /* The preview card shows what was entered so far, and says what is still missing. A price is entered in riyals. */
  const showPreview = (d) => {
    const card = $("main aside.pp-preview");
    if (!card) return;
    const before = d.key && productOf(d.key);
    const old = before && !before.made;
    /* The same picture as in the list (setPicture): a watch, the design's own product by its name, or the empty box. */
    $("main").dataset.picture = normalProductDemo() ? (d.cat === WATCHES ? "watch" : old ? "" : "none") : "none";
    const about = d.title ?? before?.about ?? "";
    const none = t("لم يُحدد بعد", "Not set yet");
    $("h3", card).textContent = d.name || t("اسم المنتج", "Product name");
    $(".pp-desc", card).textContent = about.length > 130 ? `${about.slice(0, 130).trim()}...` : about || t("لا يوجد وصف بعد.", "No description yet.");
    $(".pp-price", card).textContent = d.price ? t(`${Number(d.price).toFixed(2)} ر.س`, `SAR ${Number(d.price).toFixed(2)}`) : t("لم يُحدد السعر بعد", "No price yet");
    const facts = [
      d.cat ? categoryOf(d) : none,
      d.brand || old ? t("علامة تجريبية", "Sample brand") : none,
      before?.sku ?? nextSku(store()),
      d.stock ? t(`${Number(d.stock)} قطعة`, `${Number(d.stock)} units`) : none,
      d.weight || old ? t(`${d.weight || "0.25"} كجم`, `${d.weight || "0.25"} kg`) : none,
    ];
    $$("dl dd bdi", card).forEach((fact, i) => { fact.textContent = facts[i]; });
  };
  /* The design's watch has a text about a chair. */
  const sampleText = () => {
    const text = $("main aside .pp-desc");
    if (text) text.textContent = t("ساعة رجالية بسوار من الجلد الطبيعي وتصميم كلاسيكي يناسب العمل والمناسبات.", "A men's watch with a genuine leather strap and a classic design for work and special occasions.");
  };
  const draftSteps = (frame) => {
    note(notices[frame], "عرض تجريبي: لا يُرفع أي ملف.", "Demo: no file is uploaded.");
    if (productReview()) {
      for (const indicator of $$("main .pp-photo :is(.pp-counter, .pp-dots)")) indicator.remove();
      $("main .pp-save")?.remove();
      if (frame === "V059") {
        document.documentElement.classList.add("souqak-product-review-shipping");
        $("main .pp-primary")?.remove();
        $("main .pp-back")?.removeAttribute("aria-describedby");
        note("#note-actions", "الحفظ والنشر غير متاحين في هذه المعاينة.", "Saving and publishing are unavailable in this review.");
      }
    }
    const d = draft();
    /* A later step that is opened on its own, without a draft, keeps the design's watch. */
    if (productReview() || frame === "V057" || read()[draftKey()]) showPreview(d);
    else sampleText();
    if (d.key) {
      for (const element of $$("main h1, main nav [aria-current=page]")) element.textContent = t("تعديل المنتج", "Edit product");
    }
  };
  for (const frame of ["V057", "V058", "V061", "V059"]) {
    rule(frame, "main button", { text: [/^(أضف إلى السلة|Add to cart)/], see: ".d-cart", run: (button) => {
      let line = $(".d-cart");
      if (!line) {
        line = make("p", null, null, { margin: "8px 0 0" });
        line.className = "d-cart";
        line.setAttribute("role", "status");
        line.dataset.count = "0";
        button.after(line);
      }
      line.dataset.count = Number(line.dataset.count) + 1;
      line.textContent = t(`في السلة التجريبية: ${line.dataset.count} (لا يُطلب شيء)`, `In the demo basket: ${line.dataset.count} (nothing is ordered)`);
    } });
  }
  const saveDraft = both("حفظ كمسودة", "Save as draft");
  for (const frame of ["V058", "V061", "V059"]) rule(frame, "main button", { text: saveDraft, to: "V056", when: normalProductDemo, run: () => {
    if (frame === "V061") readPrice();
    keep("off");
  } });

  /* The form's own choice is "watches"; the list's categories are added as c1, c2 and so on. */
  const chosenCategory = () => (valueOf(categoryField) === "watches" ? WATCHES : Number(valueOf(categoryField).slice(1)) || undefined);
  const basicName = { selector: nameField, error: "souqak-d-name-error", message: both("اكتب اسم المنتج أولًا.", "Enter the product name first.") };
  const basicCategory = { selector: categoryField, error: "souqak-d-category-error", message: both("اختر التصنيف أولًا.", "Choose a category first.") };
  const requireBasic = ({ selector, error, message }) => {
    if (valueOf(selector)) return true;
    const field = $(selector);
    $(`#${error}`).textContent = pick(message);
    field.setAttribute("aria-invalid", "true");
    field.focus();
    return false;
  };
  const basics = () => {
    setDraft({ name: valueOf(nameField).slice(0, 60), title: valueOf("main textarea").slice(0, 200), brand: valueOf(brandField), cat: chosenCategory() });
  };
  rule("V057", "main button", { text: both("التالي", "Next"), to: "V058",
    setup: [fill(nameField, "Sample watch"), fill(categoryField, "watches")],
    run: () => {
      if (!requireBasic(basicName) || !requireBasic(basicCategory)) return false;
      basics();
    },
  });
  rule("V057", "main button", { text: saveDraft, to: "V056", when: normalProductDemo, setup: [fill(nameField, "Sample watch")], run: () => {
    if (!requireBasic(basicName)) return false;
    basics();
    keep("off");
  } });
  rule("V057", "main button", { text: both("إضافة مواصفة", "Add specification"), see: ".souqak-d-spec",
    setup: [fill("main select[data-label=color]", "black")],
    run: () => {
      const color = $("main select[data-label=color]");
      if (!color.value) { say("اختر اللون أولًا.", "Choose a color first."); color.focus(); return; }
      const line = make("p");
      line.className = "souqak-d-spec";
      line.textContent = `${t("اللون", "Color")}: ${color.selectedOptions[0].textContent}`;
      /* A full row among the chips, inside the card's own padding. */
      line.style.flexBasis = "100%";
      line.style.margin = "0";
      if (!$$(".souqak-d-spec").some((item) => item.textContent === line.textContent)) color.closest(".pb-chips").append(line);
    },
  });
  onEnter("V057", () => {
    const category = $(categoryField);
    if (category) CATS.forEach((cat, i) => { if (i + 1 !== WATCHES) category.add(new Option(pick(cat), `c${i + 1}`)); });
    style(`.souqak-d-basics-error { margin: 0; color: #b42318; font-size: 13px; }
      .souqak-d-basics-error:not(:empty) { margin-block-start: 4px; }`);
    for (const { selector, error } of [basicName, basicCategory]) {
      if ($(`#${error}`)) continue;
      const field = $(selector);
      const label = field.closest("label");
      const group = make("div");
      label.before(group);
      group.append(label);
      const notice = make("p", "", group);
      notice.id = error;
      notice.className = "souqak-d-basics-error";
      notice.setAttribute("role", "alert");
      const descriptions = (field.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      field.setAttribute("aria-describedby", [...new Set([...descriptions, error])].join(" "));
      const clear = () => {
        if (!valueOf(selector)) return;
        notice.textContent = "";
        field.removeAttribute("aria-invalid");
      };
      field.addEventListener("input", clear);
      field.addEventListener("change", clear);
    }
    note("#specs-reason", "عرض تجريبي: يمكن إضافة اللون فقط.", "Demo: only the color can be added.");
    draftSteps("V057");
    const d = draft();
    if ($(nameField) && d.name) $(nameField).value = d.name;
    if ($("main textarea") && d.title) $("main textarea").value = d.title;
    if ($(brandField) && d.brand) $(brandField).value = d.brand;
    if (category && d.cat) category.value = d.cat === WATCHES ? "watches" : `c${d.cat}`;
    /* The preview follows the fields while they are filled. */
    for (const field of [nameField, "main textarea", categoryField, brandField]) {
      $(field)?.addEventListener("input", () => showPreview({ ...draft(), name: valueOf(nameField), title: valueOf("main textarea"), cat: chosenCategory(), brand: valueOf(brandField) }));
    }
  });

  rule("V058", "main button", { text: both("التالي", "Next"), to: "V061" });
  rule("V058", "main button", { text: both("العودة", "Back"), to: "V057" });
  rule("V058", "button.pi-remove", { see: "main", run: (button) => { button.closest("li").remove(); } });
  rule("V058", "main button", { text: [/انقر للتصفح/, /click to browse/, /إضافة صورة/, /Add image/], when: normalProductDemo, see: ".d-files li", run: (button) => uploads(button, true, "sample-picture.png", "240 KB") });
  onEnter("V058", () => draftSteps("V058"));

  rule("V061", "main button", { text: both("التالي", "Next"), to: "V059", run: () => {
    const first = $(priceField);
    if (first && !(number(first.value) > 0)) { say("اكتب سعر البيع أولًا.", "Enter the sale price first."); first.focus(); return false; }
    readPrice();
  } });
  rule("V061", "main button", { text: both("العودة", "Back"), to: "V058", run: () => { readPrice(); } });
  rule("V061", "main button", { text: both("إنشاء سمة جديدة", "Create a new option"), to: "V062", when: normalProductDemo, run: () => { readPrice(); } });
  rule("V061", "button.op-delete", { see: "main", run: (button) => {
    const row = button.closest("tr");
    /* A removed option stays removed on this product, whether the page drew it or the person made it. */
    if (row.dataset.option) setDraft({ options: (draft().options ?? []).filter((option) => option !== row.dataset.option) });
    else setDraft({ dropped: [...(draft().dropped ?? []), row.dataset.drawn] });
    row.remove();
  } });
  onEnter("V061", () => {
    editable();
    draftSteps("V061");
    const d = draft();
    for (const why of $$("#price-reason")) why.hidden = true;
    note("#stock-reason", "عرض تجريبي: سهم الحد الأدنى غير متاح.", "Demo: the minimum order arrow is unavailable.");
    note("#options-reason", "عرض تجريبي: يمكنك إنشاء سمة جديدة. المقاس واللون ثابتان.", "Demo: you can create a new option. Size and color are fixed.");
    note("#table-reason", "عرض تجريبي: يمكنك تعديل الصفوف وحذفها. اختيار اللون ثابت.", "Demo: rows can be edited and removed. The color choice is fixed.");
    if ($(priceField) && d.price) $(priceField).value = Number(d.price).toFixed(2);
    if ($("#qty") && d.stock) $("#qty").value = String(Number(d.stock));
    /* The step begins with the price and quantity in its own fields, and the preview follows them. */
    if (read()[draftKey()] && $(priceField) && $("#qty")) {
      const priced = () => showPreview({ ...draft(), price: number($(priceField).value) || 0, stock: Math.trunc(number($("#qty").value)) || 0 });
      priced();
      for (const field of [priceField, "#qty"]) $(field).addEventListener("input", priced);
    }
    if (productReview() && read().from === "V059") {
      requestAnimationFrame(() => $("main .pp-primary")?.focus());
    }
    const toggle = $("main input[role=switch]");
    toggle?.addEventListener("change", () => {
      for (const part of $$(":scope > :not(header)", toggle.closest("section"))) part.style.display = toggle.checked ? "" : "none";
    });
    const first = $("main tbody tr")?.cloneNode(true);
    if (!first) return;
    $$("main tbody tr").forEach((row, index) => {
      row.dataset.drawn = String(index);
      if (d.dropped?.includes(row.dataset.drawn)) row.remove();
    });
    for (const [index, option] of (d.options ?? []).entries()) {
      const row = first.cloneNode(true);
      row.dataset.option = option;
      const name = $("th span", row);
      const before = name.textContent.trim();
      name.textContent = option;
      for (const element of $$("[aria-label]", row)) element.setAttribute("aria-label", element.getAttribute("aria-label").replace(before, option));
      const dot = $("th i", row);
      if (dot) dot.style.visibility = "hidden";
      const code = $("td input", row);
      if (code) code.value = `DEMO-N${index + 1}`;
      $("main tbody").append(row);
    }
  });

  rule("V059", "main button", { text: both("نشر المنتج", "Publish product"), to: "V060", when: normalProductDemo, run: () => { keep("on"); } });
  rule("V059", "main button", { text: both("العودة", "Back"), to: "V061" });
  onEnter("V059", () => {
    editable();
    draftSteps("V059");
    if ($("#weight") && draft().weight) $("#weight").value = draft().weight;
    if (read()[draftKey()]) $("#weight")?.addEventListener("input", () => { setDraft({ weight: parseFloat(digits(valueOf("#weight"))) || "" }); showPreview(draft()); });
    if (productReview()) {
      const width = $("#side-1");
      if (draft().width !== undefined) width.value = draft().width;
      width.addEventListener("input", () => setDraft({ width: width.value }));
    }
    for (const why of $$("#note-visibility")) why.hidden = true;
    note("#note-shipping", "عرض تجريبي: يمكنك كتابة الأبعاد والتكلفة. الوحدات والقوائم ثابتة.", "Demo: you can type the sizes and cost. Units and menus are fixed.");
    note("#note-seo", "عرض تجريبي: يمكنك الكتابة هنا. نسخ الرابط وإزالة الكلمات غير متاحين.", "Demo: you can type here. Copying the link and removing tags are unavailable.");
  });

  rule("V062", "button.close", { to: "V061" });
  rule("V062", "button.cancel", { to: "V061" });
  rule("V062", "button.add", { see: "ul.values li:nth-child(3)", setup: [fill("#value", "Silk")], run: () => {
    if (!need("#value", "اكتب قيمة أولًا.", "Enter a value first.")) return;
    const item = make("li");
    const text = make("span", valueOf("#value").slice(0, 30), item);
    const remove = make("button", "×", item);
    remove.setAttribute("aria-label", `${t("إزالة", "Remove")} ${text.textContent}`);
    $("ul.values").append(item);
    $("#value").value = "";
  } });
  rule("V062", "ul.values button", { see: "ul.values", run: (button) => { button.closest("li").remove(); } });
  rule("V062", "button.primary", { text: both("إنشاء الخيارات", "Create options"), to: "V061",
    setup: [fill("#attribute", "Fabric")],
    run: () => {
      if (!need("#attribute", "اكتب اسم السمة أولًا.", "Enter the attribute name first.")) return false;
      const options = $$("ul.values li span").map((item) => item.textContent);
      if (!options.length) { say("أضف قيمة واحدة على الأقل.", "Add at least one value."); return false; }
      setDraft({ options: [...new Set([...(draft().options ?? []), ...options])].slice(0, 6) });
      flash("أُنشئت الخيارات في هذا العرض التجريبي.", "Options created in this demo.");
    },
  });
  onEnter("V062", () => {
    editable(".panel");
    note("#offline-note", "بيانات تجريبية.", "Sample data.");
  });

  rule("V060", ".publish-success-close button", { to: "V056" });
  rule("V060", ".publish-success-actions button", { text: both("عرض المنتج", "View product"), to: "V054" });
  rule("V060", ".publish-success-actions button", { text: both("إضافة منتج آخر", "Add another product"), to: "V057", run: () => { save({ draft: null }); } });
  onEnter("V060", () => {
    note("#success-notice", "عرض تجريبي ببيانات نموذجية.", "Demo with sample data.");
    /* The page behind the message shows the product that was published. */
    const product = read().published && productOf(read().published);
    if (product) showPreview({ ...product, name: productName(product), title: product.about });
    else sampleText();
  });

  /* The page can close these windows by itself. The list needs its own set-up, so it is opened anew. */
  const list = () => demo.go("V056");
  demo.routes({ rules, open, enter, behind: { V054: [".drawer-x", list], V060: ["#success", list] } });
})();
