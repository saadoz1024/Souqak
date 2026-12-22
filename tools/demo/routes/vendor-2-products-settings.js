/* Slice D: vendor products and settings (V022-V029, V035, V037-V052, V054-V062).
   Header and side menu belong to slice C. Sample data only: nothing is uploaded or sent. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const t = (ar, en) => demo.t(ar, en);
  const both = (ar, en) => [ar, en];

  /* A short message on this page, or on the page that opens next. */
  const say = (ar, en) => {
    let box = $("#souqak-d-say");
    if (!box) {
      box = document.createElement("p");
      box.id = "souqak-d-say";
      box.setAttribute("role", "status");
      Object.assign(box.style, {
        position: "fixed", insetInlineEnd: "12px", bottom: "68px", zIndex: "2147482000", margin: "0",
        maxWidth: "min(340px, calc(100vw - 24px))", padding: "10px 16px", borderRadius: "12px",
        background: "#161524", color: "#fff", font: '14px/1.5 "Readex Pro", Tahoma, sans-serif', pointerEvents: "none",
      });
      document.body.append(box);
    }
    box.textContent = t(ar, en);
    box.hidden = false;
    clearTimeout(say.timer);
    say.timer = setTimeout(() => { box.hidden = true; }, 5000);
  };
  const flash = (ar, en) => demo.save({ flash: [ar, en] });
  const showFlash = () => {
    const message = demo.read().flash;
    if (!message) return;
    demo.save({ flash: null });
    say(...message);
  };

  /* The pages say their actions are off. Inside the demo say what is true instead. */
  const note = (selector, ar = "عرض تجريبي: تبقى التغييرات في هذا المتصفح، ولا يُرفع أي ملف.", en = "Demo: changes stay in this browser. No file is uploaded.") => {
    for (const element of $$(selector)) element.textContent = t(ar, en);
  };
  const editable = (selector = "main") => {
    for (const element of $$(`${selector} fieldset, ${selector} input, ${selector} textarea, ${selector} select`)) {
      if (element.type === "file") continue;
      for (const name of ["disabled", "readonly", "aria-disabled", "aria-describedby"]) element.removeAttribute(name);
    }
  };
  /* A link between two screens that the page content does not have, under the page heading. */
  const addLink = (id, ar, en) => {
    const heading = $("main h1");
    if (!heading || $(`#${id}`)) return;
    let row = $("#souqak-d-links");
    if (!row) {
      row = document.createElement("div");
      row.id = "souqak-d-links";
      /* The heading may sit in a row with a note; the links go below that row. */
      let block = heading;
      while (block.parentElement.tagName !== "MAIN" && block.parentElement.children.length < 3) block = block.parentElement;
      const subtitle = block === heading && block.nextElementSibling?.tagName === "P";
      (subtitle ? block.nextElementSibling : block).after(row);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.id = id;
    button.textContent = t(ar, en);
    Object.assign(button.style, {
      display: "inline-flex", alignItems: "center", minHeight: "44px", margin: "8px 0", marginInlineEnd: "12px",
      padding: "0 16px", border: "1px solid #6b3fa0", borderRadius: "10px", background: "#fff", color: "#4b2a76",
      font: "inherit", cursor: "pointer",
    });
    row.append(button);
  };
  const flip = (element) => {
    element.setAttribute("aria-checked", String(element.getAttribute("aria-checked") !== "true"));
  };
  const swap = (from, to, root = document.body) => {
    if (!from || !to || from === to) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
    }
  };
  const value = (selector) => ($(selector)?.value || "").trim();
  const need = (selector, ar, en) => {
    if (value(selector)) return true;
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
  const rule = (from, on, more) => rules.push({ from, on, ...more });
  /* Built React pages must take over their own markup before it is changed. */
  const hydrated = async () => {
    if (!$('script[src*="/_next/"]')) return;
    const taken = (element) => Object.keys(element).some((key) => key.startsWith("__reactFiber"));
    for (let wait = 0; wait < 200; wait++) {
      const parts = $$("main, main *");
      if (parts.length && parts.every((part) => part.closest("svg") || taken(part))) break;
      await new Promise((done) => setTimeout(done, 25));
    }
    await new Promise((done) => setTimeout(done, 50));
  };
  const onEnter = (frame, run) => {
    enter[frame] = async () => {
      await hydrated();
      /* On a phone the Demo guide button would cover the last button of the page. */
      if (matchMedia("(max-width: 699px)").matches) document.body.style.paddingBottom = "72px";
      run?.();
      showFlash();
    };
  };

  /* ---------- categories, attributes, brands, tags ---------- */
  const lists = [
    { list: "V022", form: "V026", view: "categories", add: both("إضافة فئة ＋", "Add category ＋"), column: 2 },
    { list: "V023", form: "V027", view: "attributes", add: both("إضافة سمة ＋", "Add attribute ＋"), column: 1 },
    { list: "V024", form: "V028", view: "brands", add: both("إضافة علامة تجارية ＋", "Add brand ＋") },
    { list: "V025", form: "V029", view: "tags", add: both("إضافة علامة ＋", "Add tag ＋"), column: 1 },
  ];
  const cellText = (cell, text) => {
    const last = [...cell.childNodes].pop();
    if (last) last.textContent = text;
  };
  const addedRows = ({ list, column }) => {
    for (const name of demo.read().added?.[list] ?? []) {
      if (list === "V024") {
        const first = $("#catalog li");
        if (!first) return;
        const item = first.cloneNode(true);
        item.querySelector(".mark").textContent = name[0];
        item.querySelector("strong").textContent = name;
        item.querySelector("p").textContent = t("عدد العناصر: ٠", "Items: 0");
        first.before(item);
      } else {
        const first = $("#catalog tbody tr");
        if (!first) return;
        const row = first.cloneNode(true);
        const cells = row.querySelectorAll("td");
        cellText(cells[0], t("جديد", "New"));
        cellText(cells[column], name);
        if (list === "V023") cellText(cells[2], "—");
        if (list === "V025") cellText(cells[2], "—");
        for (const button of row.querySelectorAll("button")) button.remove();
        first.before(row);
      }
    }
  };
  for (const item of lists) {
    const { list, form, view, add } = item;
    rule(list, "button.add", { text: add, to: form });
    onEnter(list, () => {
      note("#availability", "عرض ببيانات تجريبية.", "Sample data.");
      addedRows(item);
      /* The picker on the page changes the view; keep the demo frame in step with it. */
      $("#appearance")?.addEventListener("change", (event) => {
        const next = lists.find((entry) => entry.view === event.target.value);
        if (next && next.list !== list) demo.go(next.list);
      });
      $("#appearance")?.addEventListener("change", () => addedRows(item));
    });

    const name = 'main input[name="name"]';
    const create = {
      to: list,
      setup: [fill(name, "Sample")],
      run: () => {
        if (!need(name, "اكتب الاسم أولًا.", "Enter a name first.")) return false;
        const added = { ...demo.read().added };
        added[list] = [value(name).slice(0, 60), ...(added[list] ?? [])].slice(0, 5);
        demo.save({ added });
        flash("أُضيف في هذا العرض التجريبي.", "Added in this demo.");
      },
    };
    rule(form, "main button", { text: [/^(احفظ|Save)$/, /^(نشر|Publish)$/], ...create });
    rule(form, "main button", { text: both("إلغاء", "Cancel"), to: list });
    onEnter(form, () => {
      editable();
      note("#unavailable, #review-note");
    });
  }

  /* ---------- notification settings ---------- */
  rule("V035", "main [role=switch], main [role=checkbox]", { run: flip, see: "main [role=switch]" });
  onEnter("V035", () => { editable(); note("#review-note"); });

  /* ---------- shipping companies ---------- */
  const carriers = {
    "north-trail": both("مسار الشمال التجريبي", "North Trail Demo"),
    "north-trail-repeat": both("مسار الشمال التجريبي", "North Trail Demo"),
    "amber-route": both("طريق العنبر التجريبي", "Amber Route Demo"),
    "dune-link": both("رابط الكثبان التجريبي", "Dune Link Demo"),
    "coast-parcel": both("طرود الساحل التجريبية", "Coast Parcel Demo"),
  };
  const connected = () => {
    const carrier = demo.read().carrier;
    if (!carrier) return;
    const shipped = demo.read().shipped ?? [];
    if (!shipped.some((item) => item[1] === carrier[1])) demo.save({ shipped: [...shipped, carrier] });
  };

  rule("V037", "button.add", { text: [/إضافة شركة شحن/, /Add shipping company/], to: "V038" });
  rule("V037", "#rows [role=switch]", { run: flip, see: "#rows [role=switch]" });
  onEnter("V037", () => {
    note("#action-note, #preview-note", "بيانات تجريبية.", "Sample data.");
    /* The page's own list, so search and filters include the new company. */
    if (typeof companies === "undefined") return;
    for (const name of demo.read().shipped ?? []) {
      companies.push({ mark: name[1].slice(0, 2).toUpperCase(), color: "#4b2a76", name, status: "active", on: true, has: [true, true, true], age: ["الآن", "Just now"], date: ["اليوم", "Today"], fresh: true });
    }
    if (demo.read().shipped?.length) { renderChrome(); renderList(); }
  });

  rule("V038", 'body:has(input[value="custom"]:checked) main button', { text: both("التالي", "Next"), to: "V040",
    setup: ['input[value="custom"]'], run: () => { demo.save({ carrier: null }); } });
  rule("V038", "main button", { text: both("التالي", "Next"), to: "V039",
    run: () => { demo.save({ carrier: carriers[$('input[name="v038-provider"]:checked')?.value] }); } });
  rule("V038", "main button", { text: both("إلغاء", "Cancel"), to: "V037" });
  onEnter("V038", () => note("#v038-unavailable", "بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));

  const secrets = 'input[type=text], input[type=password]';
  rule("V039", "button", { text: both("اختبار الاتصال", "Test connection"), to: "V041",
    setup: [() => {
      for (const input of [...document.querySelectorAll(secrets)].slice(0, 3)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "sample");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }],
    run: () => {
      const empty = $$(secrets).slice(0, 3).find((input) => !input.value.trim());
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
    const carrier = demo.read().carrier;
    if (carrier) swap(t(...carriers["dune-link"]), t(...carrier));
  });

  const company = "main input:not([type])";
  rule("V040", "button", { text: both("حفظ وإضافة الشركة", "Save and add company"), to: "V042",
    setup: [fill("main input[autocomplete=off]", "Sample carrier")],
    run: () => {
      const first = $("main input");
      if (!first.value.trim()) {
        say("اكتب اسم شركة الشحن أولًا.", "Enter the shipping company name first.");
        first.focus();
        return false;
      }
      const invalid = $$("main input").find((input) => !input.checkValidity());
      if (invalid) { invalid.reportValidity(); return false; }
      const name = first.value.trim().slice(0, 60);
      demo.save({ carrier: [name, name] });
      connected();
    },
  });
  rule("V040", "button", { text: both("إلغاء", "Cancel"), to: "V037" });
  onEnter("V040", () => note("main footer p", "بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."));

  for (const frame of ["V041", "V042"]) {
    rule(frame, "main button", { text: both("إضافة شركة شحن جديدة", "Add another shipping company"), to: "V038" });
    rule(frame, "main button", { text: both("العودة إلى إدارة شركات الشحن", "Back to shipping companies"), to: "V037" });
  }
  onEnter("V041", () => {
    const carrier = demo.read().carrier;
    if (carrier) swap("Qafilo", t(...carrier), $("main"));
    note("#review-note", "بيانات تجريبية. لم يتم ربط أي شركة حقيقية.", "Sample data. No real company was connected.");
  });
  onEnter("V042", () => {
    const carrier = demo.read().carrier;
    const name = $("main dl dd");
    if (carrier && name) name.textContent = t(...carrier);
    note("#v042-unavailable", "بيانات تجريبية. لم يُرسل أي شيء.", "Sample data. Nothing was sent.");
  });

  /* ---------- shipping and security settings ---------- */
  rule("V043", "button.wide", { text: [/إدارة شركات الشحن/, /Manage shipping companies/], to: "V037" });
  rule("V043", "button.switch", { run: flip, see: "button.switch" });
  rule("V043", "button.save", { run: () => say("حُفظت الإعدادات في هذا العرض التجريبي.", "Settings saved in this demo."), see: "#souqak-d-say" });
  rule("V043", "button", { text: both("إلغاء", "Cancel"), to: "V043" });
  onEnter("V043", () => {
    note("#why-edit, #why-save", "عرض تجريبي: تبقى التغييرات في هذا المتصفح.", "Demo: changes stay in this browser.");
  });

  rule("V044", "button", { text: both("تسجيل خروج من كل الأجهزة", "Sign out of all devices"), to: "W011",
    run: () => { demo.save({ signedIn: false }); } });
  onEnter("V044");

  /* ---------- appearance ---------- */
  rule("V045", "#souqak-d-themes", { to: "V046" });
  onEnter("V045", () => {
    editable();
    note("#review-note", "جرّب اللون والخط. بيانات تجريبية.", "Try the colour and font size. Sample data.");
    addLink("souqak-d-themes", "اختيار الثيم", "Choose a theme");
  });

  rule("V046", "main button", { text: both("عرض المتجر", "View store"), to: "W033" });
  rule("V046", "main button", { text: [/^Preview /, /^معاينة /], to: "V047" });
  rule("V046", "main button", { text: [/^Activate /, /^تفعيل /], see: "#souqak-d-say", run: (button) => {
    const theme = button.closest("li")?.querySelector("h3")?.textContent;
    demo.save({ theme: [demo.lang, theme] });
    const current = $("#current-title")?.parentElement.querySelector("p");
    if (current) current.textContent = theme;
    say("فُعّل الثيم في هذا العرض التجريبي.", "Theme activated in this demo.");
  } });
  rule("V046", "#souqak-d-colors", { to: "V045" });
  onEnter("V046", () => {
    note("#review-note", "بيانات تجريبية.", "Sample data.");
    const [language, theme] = demo.read().theme ?? [];
    const current = $("#current-title")?.parentElement.querySelector("p");
    if (current && theme && language === demo.lang) current.textContent = theme;
    addLink("souqak-d-colors", "الألوان والخطوط", "Colours and fonts");
  });

  rule("V047", "button.back", { to: "V046" });
  rule("V047", "button.view", { to: "W033" });
  rule("V047", "button.save", { to: "V046", run: () => { flash("حُفظ الثيم في هذا العرض التجريبي.", "Theme saved in this demo."); } });
  onEnter("V047", () => { note("#r-save, #r-view, #r-back", "", ""); for (const item of $$("#r-save, #r-view, #r-back")) item.hidden = true; });

  /* ---------- store settings, plans, verification, investment ---------- */
  rule("V048", "main button", { text: both("نسخ رابط المتجر", "Copy store link"), see: "#souqak-d-say", run: () => {
    say("رابط المتجر التجريبي: souqak.example/demo-store", "Sample store link: souqak.example/demo-store");
    navigator.clipboard?.writeText($("#store-link").value).then(
      () => say("نُسخ رابط المتجر.", "Store link copied."), () => {});
  } });
  rule("V048", "#souqak-d-verify", { to: "V050" });
  rule("V048", "#souqak-d-invest", { to: "V052" });
  onEnter("V048", () => {
    note("#review-note", "بيانات تجريبية.", "Sample data.");
    addLink("souqak-d-verify", "توثيق المتجر", "Verify your store");
    addLink("souqak-d-invest", "الملف الاستثماري", "Investment profile");
  });

  rule("V049", "main [role=switch]", { run: flip, see: "main [role=switch]" });
  rule("V049", "main button", { text: [/^عرض جميع التحويلات/, /^View all transfers/], to: "V018" });
  onEnter("V049", () => note("#review-note", "بيانات تجريبية. لا تُجرى أي دفعة.", "Sample data. No payment is made."));

  rule("V050", "main button", { text: [/^التالي/, /^Next/], to: "V051",
    setup: [fill("#store-name", "Sample store"), fill("#store-link", "sample-store")],
    run: () => need("#store-name", "اكتب اسم المتجر أولًا.", "Enter the store name first.")
      && need("#store-link", "اكتب رابط المتجر أولًا.", "Enter the store link first."),
  });
  onEnter("V050", () => {
    editable();
    note("#review-note", "استخدم بيانات تجريبية. لا يُرسل أي شيء.", "Use made-up details. Nothing is sent.");
  });

  rule("V051", "main button", { text: [/^رجوع/, /^العودة/, /^Back/], to: "V050" });
  rule("V051", "main button", { text: both("إرسال الطلب", "Send request"), to: "V048", run: () => {
    demo.save({ verification: "sent" });
    flash("أُرسل طلب التوثيق في هذا العرض التجريبي. لم يُرفع أي ملف.", "Verification request sent in this demo. No file was uploaded.");
  } });
  rule("V051", "main li button", { text: [/^حذف/, /^Delete/], run: (button) => { button.closest("li").remove(); }, see: "main" });
  onEnter("V051", () => note("#review-note", "ملفات تجريبية. لا يُرفع أي ملف.", "Sample files. Nothing is uploaded."));

  rule("V052", "main [role=switch]", { run: flip, see: "main [role=switch]" });
  onEnter("V052", () => note("#r-info", "جرّب المفتاح. القيم أمثلة.", "Try the switch. The values are examples."));

  /* ---------- products ---------- */
  const fresh = () => demo.read().product;
  const newName = () => fresh()?.name || t("منتج جديد", "New product");
  const draftName = () => demo.read().draft?.name || newName();
  const keep = (status) => {
    demo.save({ product: { name: draftName(), status }, draft: null });
    if (status === "off") flash("حُفظت المسودة في هذا العرض التجريبي.", "Draft saved in this demo.");
  };

  rule("V056", "button[data-view]", { text: /HyperX/, to: "V054", run: () => { demo.save({ view: null }); } });
  rule("V056", 'tr[data-key="new"] button[data-view]', { when: (d) => !!d.read().product, to: "V054", run: () => { demo.save({ view: "new" }); } });
  rule("V056", "a.btn.main", { to: "V057", native: true });
  rule("V054", ".drawer-x", { to: "V056" });
  rule("V054", ".drawer [data-del]", { to: "V055" });

  const productRows = () => {
    const state = demo.read();
    if (state.deleted) $('tr[data-key="847392"]')?.remove();
    const first = $("tr[data-key]");
    if (!state.product || !first) return;
    const row = first.cloneNode(true);
    row.dataset.key = "new";
    row.dataset.name = state.product.name;
    row.dataset.tags = JSON.stringify({ cat: 1, status: state.product.status, stock: true });
    const title = row.querySelector(".c-name .cut");
    for (const extra of row.querySelectorAll(".c-name .cut")) if (extra !== title) extra.remove();
    title.textContent = state.product.name;
    title.title = state.product.name;
    title.removeAttribute("aria-hidden");
    title.className = "cut";
    row.querySelector("small").textContent = "SKU: DEMO-NEW";
    for (const input of row.querySelectorAll("input")) input.disabled = true;
    const on = state.product.status === "on";
    row.querySelector("[data-shown]").checked = on;
    const pill = row.querySelector(".pill");
    pill.className = `pill pill-${state.product.status}`;
    pill.textContent = on ? t("منشور", "Published") : t("غير منشور", "Not published");
    row.querySelector("[data-view]").setAttribute("aria-label", `${t("عرض التفاصيل", "View details")}: ${state.product.name}`);
    first.before(row);
  };
  onEnter("V056", productRows);
  onEnter("V054", () => {
    const state = demo.read();
    if (state.view === "new" && state.product) {
      const heading = $(".drawer h3");
      if (heading) heading.textContent = state.product.name;
      const sku = $(".drawer .sku");
      if (sku) sku.textContent = "SKU: DEMO-NEW";
    }
  });

  rule("V055", "button.keep", { to: "V056" });
  rule("V055", "button.remove", { to: "V056", run: () => {
    demo.save(demo.read().view === "new" ? { product: null, view: null } : { deleted: true });
    flash("حُذف المنتج من هذا العرض التجريبي.", "Product deleted in this demo.");
  } });
  onEnter("V055", () => note("#review-note", "بيانات تجريبية.", "Sample data."));

  /* Add a product: V057 basics, V058 images, V061 price and options, V059 shipping, V060 published. */
  const nameField = "main .fields input[type=text]";
  const categoryField = "main .field-pair label:nth-child(2) select";
  const steps = { V057: "#notice", V058: "#offline-reason", V061: "#options-notice, .offline-notice", V059: "#fixture-notice" };
  const draftSteps = (frame) => {
    note(steps[frame], "عرض تجريبي: لا يُرفع أي ملف.", "Demo: no file is uploaded.");
    /* The preview card shows the name the person typed. */
    const typed = demo.read().draft?.name;
    if (typed && frame !== "V058") swap(t("ساعة بسوار جلدي", "Leather strap watch"), typed, $("main aside") ?? document.createElement("div"));
  };
  const saveDraft = both("حفظ كمسودة", "Save as draft");
  for (const frame of ["V058", "V061", "V059"]) rule(frame, "main button", { text: saveDraft, to: "V056", run: () => { keep("off"); } });

  rule("V057", "main button", { text: both("التالي", "Next"), to: "V058",
    setup: [fill(nameField, "Sample watch"), fill(categoryField, "watches")],
    run: () => {
      if (!need(nameField, "اكتب اسم المنتج أولًا.", "Enter the product name first.")) return false;
      if (!need(categoryField, "اختر التصنيف أولًا.", "Choose a category first.")) return false;
      demo.save({ draft: { name: value(nameField).slice(0, 60), category: value(categoryField) } });
    },
  });
  rule("V057", "main button", { text: saveDraft, to: "V056",
    setup: [fill(nameField, "Sample watch")],
    run: () => {
      if (!need(nameField, "اكتب اسم المنتج أولًا.", "Enter the product name first.")) return false;
      demo.save({ draft: { name: value(nameField).slice(0, 60) } });
      keep("off");
    },
  });
  rule("V057", "main button", { text: both("إضافة مواصفة", "Add specification"), see: ".souqak-d-spec",
    setup: [fill("main select[data-label=color]", "black")],
    run: () => {
      const select = $("main select[data-label=color]");
      if (!select.value) { say("اختر اللون أولًا.", "Choose a colour first."); select.focus(); return; }
      const line = document.createElement("p");
      line.className = "souqak-d-spec";
      line.textContent = `${t("اللون", "Color")}: ${select.selectedOptions[0].textContent}`;
      if (!$$(".souqak-d-spec").some((item) => item.textContent === line.textContent)) select.closest("section").append(line);
    },
  });
  onEnter("V057", () => {
    draftSteps("V057");
    const draft = demo.read().draft;
    if (!draft) return;
    if ($(nameField)) $(nameField).value = draft.name;
    if (draft.category && $(categoryField)) $(categoryField).value = draft.category;
  });

  rule("V058", "main button", { text: both("التالي", "Next"), to: "V061" });
  rule("V058", "main button", { text: both("العودة", "Back"), to: "V057" });
  rule("V058", "button.remove", { see: "main", run: (button) => { button.closest("li").remove(); } });
  onEnter("V058", () => draftSteps("V058"));

  rule("V061", "main button", { text: both("التالي", "Next"), to: "V059" });
  rule("V061", "main button", { text: both("العودة", "Back"), to: "V058" });
  rule("V061", "main button", { text: both("إنشاء سمة جديدة", "Create an option"), to: "V062" });
  rule("V061", "button.option-remove", { see: "main", run: (button) => { button.closest("tr").remove(); } });
  onEnter("V061", () => {
    draftSteps("V061");
    const first = $("main tbody tr");
    if (!first) return;
    for (const [index, option] of (demo.read().options ?? []).entries()) {
      const row = first.cloneNode(true);
      const cells = row.querySelectorAll("th, td");
      cells[0].textContent = option;
      cells[1].textContent = `DEMO-N${index + 1}`;
      row.querySelector("button")?.setAttribute("aria-label", `${t("إزالة", "Remove")} · ${option}`);
      $("main tbody").append(row);
    }
  });

  rule("V059", "main button", { text: both("نشر المنتج", "Publish product"), to: "V060", run: () => { keep("on"); } });
  rule("V059", "main button", { text: both("العودة", "Back"), to: "V061" });
  onEnter("V059", () => { editable(); draftSteps("V059"); });

  rule("V062", "button.close", { to: "V061" });
  rule("V062", "button.cancel", { to: "V061" });
  rule("V062", "button.add", { see: "ul.values li:nth-child(3)", setup: [fill("#value", "Silk")], run: () => {
    if (!need("#value", "اكتب قيمة أولًا.", "Enter a value first.")) return;
    const item = document.createElement("li");
    const text = document.createElement("span");
    const remove = document.createElement("button");
    text.textContent = value("#value").slice(0, 30);
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${t("إزالة", "Remove")} ${text.textContent}`);
    item.append(text, remove);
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
      demo.save({ options: options.slice(0, 6) });
      flash("أُنشئت الخيارات في هذا العرض التجريبي.", "Options created in this demo.");
    },
  });
  onEnter("V062", () => {
    editable(".panel");
    note("#offline-note", "بيانات تجريبية.", "Sample data.");
  });

  rule("V060", ".publish-success-close button", { to: "V056" });
  rule("V060", "main button", { text: both("عرض المنتج", "View product"), to: "V054", run: () => { demo.save({ view: "new" }); } });
  rule("V060", "main button", { text: both("إضافة منتج آخر", "Add another product"), to: "V057", run: () => { demo.save({ draft: null }); } });
  onEnter("V060", () => note("#success-notice", "عرض تجريبي ببيانات نموذجية.", "Demo with sample data."));

  demo.routes({ rules, open, enter });
})();
