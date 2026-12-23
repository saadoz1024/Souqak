/* Slice C, second part: every other visible control of the daily Vendor screens does something with sample data.
   Nothing is sent, uploaded or saved outside this browser tab. All text is written with textContent. */
(() => {
  "use strict";
  const demo = () => window.SouqakDemo;
  const t = (ar, en) => demo().t(ar, en);
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const make = (tag, text, parent, more = {}) => {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    Object.assign(element, more);
    parent?.append(element);
    return element;
  };
  const paint = (element, style) => Object.assign(element.style, style) && element;
  const store = (key, fallback) => demo().read()[key] ?? fallback;
  const keep = (key, value) => demo().save({ [key]: value });

  /* ---------- a short message, a panel, a choice list, a sample file ---------- */

  /* The first file of this slice draws the message. */
  const say = (ar, en) => {
    window.SouqakVendorSay(demo(), ar, en);
    return false;
  };

  const button = (text, parent, run, primary) => {
    const element = make("button", text, parent, { type: "button" });
    paint(element, {
      minHeight: "44px", padding: "8px 16px", borderRadius: "12px", cursor: "pointer", font: "inherit",
      border: primary ? "0" : "1px solid #d9d5e3", background: primary ? "#6b3fa0" : "#fff", color: primary ? "#fff" : "#1a144f",
    });
    element.addEventListener("click", () => run(element));
    return element;
  };

  /* A modal panel of the demo. Escape, Close and the browser's Back all close it, and focus returns. */
  let panel = null;
  let after = null;
  const shut = (then) => {
    after = then || null;
    if (!panel) return after?.();
    panel.close();
  };
  const sheet = (title, fill) => {
    panel?.remove();
    const opener = document.activeElement;
    const dialog = make("dialog", null, document.body, { id: "demo-sheet" });
    dialog.setAttribute("aria-labelledby", "demo-sheet-title");
    paint(dialog, {
      width: "min(440px, calc(100vw - 32px))", maxHeight: "calc(100dvh - 32px)", overflow: "auto", padding: "24px",
      border: "0", borderRadius: "16px", background: "#fff", color: "#1a144f", textAlign: "start",
      font: "inherit", fontSize: "14px", lineHeight: "1.6",
    });
    dialog.dir = demo().lang === "ar" ? "rtl" : "ltr";
    paint(make("h2", title, dialog, { id: "demo-sheet-title" }), { margin: "0 0 12px", fontSize: "20px" });
    const body = paint(make("div", null, dialog), { display: "grid", gap: "12px" });
    fill(body);
    button(t("إغلاق", "Close"), body, () => shut());
    panel = dialog;
    if (!history.state?.demoPanel) {
      const base = { ...history.state, demoBase: demo().frame };
      history.replaceState(base, "");
      history.pushState({ ...base, demoPanel: true }, "");
    }
    dialog.addEventListener("close", () => {
      if (panel !== dialog) return;
      panel = null;
      dialog.remove();
      const then = after;
      after = null;
      const done = () => {
        if (opener?.isConnected) opener.focus();
        then?.();
      };
      if (history.state?.demoPanel) {
        addEventListener("popstate", done, { once: true });
        history.back();
      } else done();
    });
    dialog.showModal();
    return false;
  };
  addEventListener("popstate", () => { if (panel && !history.state?.demoPanel) panel.close(); });

  const line = (parent, ar, en) => paint(make("p", t(ar, en), parent), { margin: "0" });
  const missing = (title) => sheet(title, (body) =>
    line(body, "هذا القسم غير مشمول في العرض التجريبي.", "This section is not part of the demo."));
  /* items: [label, what happens] */
  const choose = (title, items) => sheet(title, (body) => {
    for (const [label, run] of items) button(label, body, () => shut(run));
  });
  const field = (parent, label, more = {}) => {
    const wrap = paint(make("label", null, parent), { display: "grid", gap: "4px" });
    make("span", label, wrap);
    const input = make(more.rows ? "textarea" : "input", null, wrap, more);
    paint(input, { minHeight: "44px", padding: "8px 12px", border: "1px solid #d9d5e3", borderRadius: "10px", font: "inherit", width: "100%", boxSizing: "border-box" });
    return input;
  };
  /* A form in a panel. need: the fields that must not be empty. */
  const form = (title, fields, submit, done) => sheet(title, (body) => {
    const inputs = fields.map(([label, more]) => field(body, label, more));
    button(submit, body, () => {
      const empty = inputs.find((input) => !input.value.trim() && !input.readOnly);
      if (empty) {
        say("املأ الحقل المطلوب أولاً.", "Fill in the required field first.");
        return empty.focus();
      }
      const values = inputs.map((input) => input.value.trim().slice(0, 200));
      shut(() => done(values));
    }, true);
  });
  const download = (name, lines) => {
    const url = URL.createObjectURL(new Blob([[t("ملف تجريبي من عرض سوقك. البيانات ليست حقيقية.", "Sample file from the Souqak demo. The data is not real."), ...lines].join("\r\n")], { type: "text/plain;charset=utf-8" }));
    const link = make("a", null, document.body, { href: url, download: name });
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return say("نُزّل ملف تجريبي.", "A sample file was downloaded.");
  };
  const rowsAsText = (table) => $$("tbody tr", table).filter((row) => !row.hidden).map((row) =>
    [...row.cells].map((cell) => [...cell.childNodes].filter((node) => !node.classList?.contains("mobile-label")).map((node) => node.textContent.trim()).join(" ")).filter(Boolean).join(" | "));

  /* ---------- rules ---------- */

  const rules = [];
  const present = function (now) {
    return now.elements(this).length > 0 && ![...document.querySelectorAll("dialog:modal")].some((dialog) =>
      !dialog.closest("#souqak-demo-guide") && !now.elements(this).some((element) => dialog.contains(element)));
  };
  /* A control that does its own thing on the page it is on. run(element) */
  const act = (from, on, run, more = {}) => rules.push({
    from, on, when: present, see: "#demo-sheet[open], #demo-note:not([hidden])",
    run: (element) => { run(element); return false; }, ...more,
  });

  const chrome = ":is(header,nav,aside,.side) :is(li:not(:has(a,button,li)),a,button):not([aria-expanded])";
  const words = (...names) => new RegExp(`^[^\\p{L}\\p{N}]*(?:${names.join("|")})[^\\p{L}\\p{N}]*$`, "u");
  const shownInPlace = function (now) {
    return present.call(this, now) && now.elements(this).some((element) => element.getClientRects().length > 0);
  };

  /* Header and menu entries that have no screen. */
  for (const names of [["Membership", "Our membership", "Memberships", "عضويتنا"], ["About us", "About", "من نحن"], ["Contact us", "Contact", "اتصل بنا"]]) {
    act("*Vendor", chrome, (element) => missing(demo().label(element)), { text: words(...names), when: shownInPlace, not: ["V054", "V062"] });
  }

  /* ---------- V001-V008 new store ---------- */

  act("V001", "button.button.soft.small", (element) => sheet(demo().label(element), (body) => {
    line(body, "عرض تجريبي: لا يُربط أي حساب ولا تُرسل بيانات.", "Demo: no account is connected and nothing is sent.");
    button(t("متابعة بمستخدم تجريبي", "Continue as a sample user"), body, () => shut(() => { keep("signedIn", true); demo().go("V017"); }), true);
  }));
  act("V002", "button.help-button", () => sheet(t("المساعدة عبر واتساب", "Help on WhatsApp"), (body) =>
    line(body, "عرض تجريبي: لا تُفتح محادثة ولا يُرسل أي شيء.", "Demo: no chat is opened and nothing is sent.")));
  act("V004", "button.edit", () => say("البريد في العرض تجريبي وثابت.", "The demo email is a fixed sample."));
  act("V004", "button.resend", () => say("لا يُرسل أي رمز في العرض. أي أرقام تكفي.", "The demo sends no code. Any digits work."));
  const sampleMark = (element, name) => {
    let mark = $(".demo-chosen", element);
    if (mark) { mark.remove(); return say("أُزيل الملف التجريبي.", "Sample file removed."); }
    mark = make("span", `✓ ${name}`, element, { className: "demo-chosen" });
    paint(mark, { display: "block", width: "100%", overflowWrap: "anywhere" });
    return say("اختير ملف تجريبي. لم يُرفع أي شيء.", "Sample file chosen. Nothing was uploaded.");
  };
  act("V006", "button.upload", (element) => sampleMark(element, "sample-image.png"));
  act("V008", "button.drop", () => {
    const list = $(".files ul");
    if ($$("li", list).length >= 6) return say("يكفي هذا العدد من الملفات التجريبية.", "That is enough sample files.");
    const item = make("li", null, list, { className: "file" });
    paint(item, { display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center", justifyContent: "space-between" });
    make("p", "sample-document.pdf", item);
    button(t("حذف الملف التجريبي", "Delete the sample file"), item, () => item.remove());
    say("أضيف ملف تجريبي. لم يُرفع أي شيء.", "Sample file added. Nothing was uploaded.");
  });
  act("V008", "button.file-action", (element) => { element.closest("li").remove(); say("حُذف الملف من العرض.", "File removed from the demo."); },
    { text: [/^Delete/, /^حذف/], see: "#demo-note" });
  act("V008", "button.file-action", () => download("sample-file.txt", ["sample-file.pdf"]), { text: [/^Download/, /^تنزيل/, /^تحميل/] });

  /* ---------- tables: row menus, status, pages ---------- */

  const statuses = [["s-new", "جديد", "New"], ["s-busy", "قيد التنفيذ", "Processing"], ["s-done", "مكتمل", "Completed"], ["s-off", "ملغى", "Cancelled"]];
  const orderNo = (element) => demo().label(element).match(/\d+/)?.[0];
  /* Kept by order number in the first file, which also puts it back after a redraw or a reload. */
  const setOrder = (no, status) => window.SouqakVendorOrderStatus(no, status[0]);
  act(["V010", "V011", "V016", "V053"], "main tbody button.kebab", (element) => {
    const row = element.closest("tr");
    const no = orderNo(element);
    choose(`${t("الطلب", "Order")} #${no}`, [
      [t("عرض تفاصيل الطلب", "View order details"), () => {
        const view = $("button.mini:not(.kebab)", row);
        view.click();
      }],
      ...statuses.slice(1).map((status) => [`${t("تغيير الحالة إلى", "Change status to")}: ${t(status[1], status[2])}`, () => setOrder(no, status)]),
    ]);
  });
  act("V012", "dialog.drawer .act.change", () => {
    const no = $("dialog.drawer .dr-no").textContent.replace(/\D/g, "");
    choose(t("تغيير حالة الطلب", "Change order status"), statuses.map((status) => [t(status[1], status[2]), () => setOrder(no, status)]));
  });

  const customerName = (row) => $("b", row)?.textContent ?? "";
  const notes = (name) => sheet(`${t("ملاحظات عن", "Notes about")} ${name}`, (body) => {
    const all = store("notes", {});
    const list = make("ul", null, body);
    for (const text of all[name] ?? []) make("li", text, list);
    const input = field(body, t("ملاحظة جديدة", "New note"), { rows: 3 });
    button(t("حفظ الملاحظة", "Save note"), body, () => {
      const text = input.value.trim().slice(0, 200);
      if (!text) return say("اكتب الملاحظة أولاً.", "Write the note first.");
      keep("notes", { ...all, [name]: [...(all[name] ?? []), text] });
      make("li", text, list);
      input.value = "";
      say("حُفظت الملاحظة في العرض التجريبي.", "Note saved in the demo.");
    }, true);
  });
  const message = (name, done) => form(`${t("رسالة إلى", "Message to")} ${name}`, [[t("الرسالة", "Message"), { rows: 4 }]], t("إرسال", "Send"),
    () => { say("رسالة تجريبية: لم يُرسل أي شيء.", "Sample message: nothing was sent."); done?.(); });
  act(["V013", "V014"], "main button.kebab", (element) => {
    const row = element.closest("tr");
    const name = customerName(row);
    choose(name, [
      [t("عرض التفاصيل", "View details"), () => $("[data-open]", row).click()],
      [t("إرسال رسالة", "Send a message"), () => message(name)],
      [t("ملاحظات العميل", "Customer notes"), () => notes(name)],
      [t("حظر العميل", "Block customer"), () => { window.SouqakVendorBlockName(name); demo().go("V015"); }],
    ]);
  });
  const addCustomer = (name, city) => {
    const first = $("main tbody tr[data-i]");
    if (!first) return;
    const row = first.cloneNode(true);
    delete row.dataset.i;
    row.dataset.demoNew = "1";
    $("b", row).textContent = name;
    $("small", row).textContent = city;
    const cells = row.cells;
    $("span", cells[1]).textContent = "0";
    $("span", cells[2]).textContent = t("0 ر.س", "SAR 0");
    $("span", cells[3]).textContent = "—";
    $("span", cells[4]).className = "chip s-done";
    $("span", cells[4]).textContent = t("نشط", "Active");
    for (const extra of $$("button", cells[5])) extra.remove();
    button(t("ملاحظات", "Notes"), $(".row-actions", cells[5]) || cells[5], () => notes(name));
    first.before(row);
  };
  act(["V013", "V014"], "main button.add-btn", () => form(t("إضافة عميل تجريبي", "Add a sample customer"),
    [[t("اسم العميل", "Customer name")], [t("المدينة", "City")]], t("إضافة", "Add"), ([name, city]) => {
      keep("customers", [...store("customers", []), [name, city]].slice(-5));
      addCustomer(name, city);
      say("أضيف العميل إلى العرض التجريبي.", "Customer added to the demo.");
    }));
  act(["V013", "V014"], "main button.export", () => download("sample-customers.txt", rowsAsText($("main table"))));

  /* Sample pages: the same sample rows in another order, and it says so. */
  const turn = (element) => {
    const pager = element.closest("nav");
    const numbers = $$("button", pager).filter((item) => /^\D*\d+$/.test(demo().label(item)) && !/:/.test(demo().label(item)));
    const current = numbers.find((item) => item.getAttribute("aria-current") === "page") || numbers[0];
    const forward = /Next|التالي/.test(demo().label(element));
    const back = /Previous|السابق/.test(demo().label(element));
    /* Arabic draws the numbers from the last to the first. */
    const byValue = [...numbers].sort((a, b) => Number(demo().label(a).match(/\d+/)[0]) - Number(demo().label(b).match(/\d+/)[0]));
    const at = byValue.indexOf(current);
    const next = forward ? byValue[Math.min(at + 1, byValue.length - 1)] : back ? byValue[Math.max(at - 1, 0)] : element;
    const mark = current.classList.contains("on") ? "on" : "here";
    for (const item of numbers) {
      item.classList.toggle(mark, item === next);
      if (item === next) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    const list = $("main tbody") || $("main ul.grid, main .grid, main .cards");
    if (list) for (const child of [...list.children].reverse()) list.append(child);
    const page = demo().label(next).match(/\d+/)?.[0] ?? "";
    say(`الصفحة ${page}: بيانات تجريبية.`, `Page ${page}: sample data.`);
  };
  const lists = ["V010", "V011", "V013", "V016", "V018", "V020", "V030", "V031"];
  /* "Showing 1 to 10 of 20 results": the second number, never more than the last. */
  const perPage = (count) => {
    const line = $$("main p").find((item) => /^(Showing|عرض) \d/.test(item.textContent.trim()));
    const all = line?.textContent.match(/\d+(?=\D*$)/)?.[0];
    if (all) line.textContent = line.textContent.replace(/\d+(?=\D+\d+\D*$)/, Math.min(count, all));
    say("الأمثلة هنا أقل من صفحة واحدة.", "The sample rows fit on one page.");
  };
  /* These two pages have a list box there. For walk.mjs: 25 is chosen, then the box is pressed. */
  rules.push({ from: ["V030", "V031"], on: "main .pager .size select", native: true, see: "#demo-note:not([hidden])", setup: [() => {
    const size = $("main .pager .size select");
    size.value = "25";
    size.dispatchEvent(new Event("change"));
  }] });
  act(lists, "main nav button, main .pager button", turn, { text: [/^(Previous|Next|السابق|التالي)$/, /^(Page |الصفحة |صفحة )?\d+$/], see: "#demo-note" });
  act(lists, "main nav button, main .pager button, main .per-page button", (element) => choose(t("عدد النتائج في الصفحة", "Results per page"), [10, 25, 50].map((count) => [String(count), () => {
    const label = [...element.querySelectorAll("span, b")].find((item) => /\d/.test(item.textContent)) || element;
    if (label === element) {
      const text = [...element.childNodes].find((node) => node.nodeType === 3 && /\d/.test(node.textContent));
      if (text) text.textContent = text.textContent.replace(/\d+/, count);
    } else label.textContent = label.textContent.replace(/\d+/, count);
    perPage(count);
  }])), { text: [/^Results/, /^عدد النتائج/] });

  /* ---------- V010 notifications ---------- */

  act(["V010", "V053"], "section.notices button.all", () => sheet(t("الإشعارات", "Notifications"), (body) => {
    const list = make("ul", null, body);
    for (const item of $$("section.notices li")) make("li", [...item.querySelectorAll("b, strong, p, span, time")].filter((part) => !part.children.length).map((part) => part.textContent.trim()).filter(Boolean).join(" · ") || item.textContent.trim(), list);
    button(t("تعليم الكل كمقروء", "Mark all as read"), body, () => { keep("noticesRead", true); say("عُلّمت الإشعارات كمقروءة في العرض.", "Notifications marked as read in the demo."); }, true);
  }));

  /* ---------- V016 coupons ---------- */

  const coupons = () => store("coupons", [{ name: "GKT", code: "GKT", kind: "percent", value: "20", on: true }]);
  let editing = -1;
  const drawCoupons = () => {
    const aside = $("main form")?.closest("aside");
    if (!aside) return;
    let box = $("#demo-coupons");
    if (!box) {
      box = make("section", null, aside, { id: "demo-coupons", className: "card" });
      paint(box, { padding: "16px", marginTop: "16px", display: "grid", gap: "8px" });
      paint(aside, { height: "auto", maxHeight: "none" });
    }
    box.replaceChildren();
    make("h2", t("كوبوناتك (تجريبية)", "Your coupons (sample)"), box);
    coupons().forEach((coupon, index) => {
      const row = paint(make("div", null, box), { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" });
      make("strong", coupon.code, row);
      make("span", coupon.on ? t("فعّال", "Active") : t("متوقف", "Stopped"), row);
      const edit = button(t("تعديل", "Edit"), row, () => {
        editing = index;
        const [name, code] = $$("main form input[type=text]");
        name.value = coupon.name;
        code.value = coupon.code;
        name.focus();
        say("عدّل الحقول ثم احفظ.", "Change the fields, then save.");
      });
      edit.setAttribute("aria-label", `${t("تعديل", "Edit")} ${coupon.code}`);
      button(coupon.on ? t("إيقاف", "Stop") : t("تفعيل", "Start"), row, () => {
        const all = coupons();
        all[index] = { ...all[index], on: !all[index].on };
        keep("coupons", all);
        drawCoupons();
        say(all[index].on ? "فُعّل الكوبون في العرض." : "أُوقف الكوبون في العرض.", all[index].on ? "Coupon started in the demo." : "Coupon stopped in the demo.");
      });
    });
  };
  const saveCoupon = () => {
    const [name, code, max] = $$("main form input[type=text]");
    if (!name.value.trim() || !code.value.trim()) {
      (name.value.trim() ? code : name).focus();
      return say("اكتب اسم الكوبون ورمزه أولاً.", "Enter the coupon name and code first.");
    }
    if (max?.value.trim() && !/^[\d٠-٩]+$/.test(max.value.trim())) {
      max.focus();
      return say("الاستخدام الأقصى رقم فقط.", "Maximum uses must be a number.");
    }
    const all = coupons();
    const coupon = { name: name.value.trim().slice(0, 40), code: code.value.trim().slice(0, 20), on: true };
    if (all.some((item, index) => item.code === coupon.code && index !== editing)) return say("هذا الرمز مستخدم.", "That code is already used.");
    if (editing >= 0) all[editing] = { ...all[editing], ...coupon };
    else all.push(coupon);
    editing = -1;
    keep("coupons", all.slice(-6));
    $("main form").reset();
    drawCoupons();
    say("حُفظ الكوبون في العرض التجريبي فقط.", "Coupon saved in the demo only.");
  };
  window.SouqakVendorSaveCoupon = saveCoupon;

  /* ---------- V018-V020 wallet ---------- */

  const walletRows = () => $$("main tbody tr");
  act(["V018", "V020"], "main .tabs button", (element) => {
    const tabs = $$("main .tabs button");
    const index = tabs.indexOf(element);
    for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab === element));
    const wanted = [null, "paid", "transfer|pending|progress", "rejected"][index];
    let shown = 0;
    for (const row of walletRows()) {
      const status = $(".status", row);
      row.hidden = !!wanted && !new RegExp(wanted).test(status?.className ?? "");
      shown += row.hidden ? 0 : 1;
    }
    say(`تظهر ${shown} من الأمثلة.`, `${shown} sample rows shown.`);
  }, { see: "#demo-note" });
  act(["V018", "V020"], "main button.period, main button.filter", (element) => {
    const filtering = element.classList.contains("filter");
    const items = filtering
      ? [[t("كل العمليات", "All transactions"), ""], [t("المبالغ الواردة", "Money in"), "in"], [t("المبالغ الخارجة", "Money out"), "out"]]
      : [[t("الكل", "All"), "1"], [t("اليوم", "Today"), "0.02"], [t("آخر 7 أيام", "Last 7 days"), "0.12"], [t("آخر 30 يوماً", "Last 30 days"), "0.4"]];
    choose(filtering ? t("تصفية", "Filter") : t("الفترة", "Period"), items.map(([label, value]) => [label, () => {
      if (filtering) {
        for (const row of walletRows()) row.hidden = !!value && ($(".amount", row)?.classList.contains("negative") ? "out" : "in") !== value;
        return say(`التصفية: ${label}`, `Filter: ${label}`);
      }
      const card = element.closest("article, section, div");
      const figure = [...card.parentElement.querySelectorAll("bdi")].find((item) => card.contains(item)) || $("bdi", element.closest("[class*=card]") || card);
      if (figure) {
        figure.dataset.demoAll ??= figure.textContent;
        figure.textContent = Math.round(Number(figure.dataset.demoAll.replace(/[^\d.]/g, "")) * Number(value)).toLocaleString("en-US");
      }
      const text = [...element.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim());
      if (text) text.textContent = label;
      say(`الفترة: ${label}. مبالغ تجريبية.`, `Period: ${label}. Sample amounts.`);
    }]));
  });
  const bank = () => sheet(t("إعدادات الدفع", "Payment settings"), (body) => {
    line(body, "بيانات مصرفية تجريبية ولا يمكن تغييرها.", "Sample bank details for the demo. They cannot be changed.");
    field(body, t("المصرف", "Bank"), { value: t("مصرف تجريبي", "Sample Bank"), readOnly: true });
    field(body, t("رقم الحساب", "Account number"), { value: "•••• 0000", readOnly: true });
  });
  act(["V018", "V020"], "main button", bank, { text: [/^Payment settings/, /^إعدادات الدفع/, /^Change payout/, /^تغيير وسيلة/] });
  act("V019", "dialog button.change", bank);
  act(["V018", "V020"], "main button", () => download("sample-statement.txt", rowsAsText($("main table"))), { text: [/^Download statement/, /^تحميل كشف/] });
  act(["V018", "V020"], "main tbody button", (element) => {
    const row = element.closest("tr");
    const text = [...row.cells].slice(0, 5).map((cell) => [...cell.childNodes].filter((node) => !node.classList?.contains("mobile-label")).map((node) => node.textContent.trim()).join(" "));
    sheet(demo().label(element), (body) => {
      for (const part of text) make("p", part, body);
      button(t("تنزيل إيصال تجريبي", "Download a sample receipt"), body, () => download("sample-receipt.txt", text));
    });
  });
  const money = (value) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amountValue = () => Number($("#amount")?.value.replace(/[,\s]/g, ""));
  const summary = () => {
    const figures = $$("dialog .summary dd bdi");
    const value = amountValue();
    if (figures.length < 3 || !Number.isFinite(value)) return;
    const fee = value * 0.004;
    [value, fee, Math.max(value - fee, 0)].forEach((number, index) => { figures[index].textContent = money(number); });
  };
  act("V019", "dialog .chips button", (element) => {
    $("#amount").value = demo().label(element);
    for (const chip of $$("dialog .chips button")) chip.setAttribute("aria-pressed", String(chip === element));
    summary();
    say("حُدّث الملخص.", "Summary updated.");
  }, { see: "#demo-note" });
  window.SouqakVendorWithdraw = () => {
    const value = amountValue();
    if (value >= 100 && value <= 23975) return true;
    $("#amount")?.focus();
    say("أدخل مبلغاً بين 100 و 23,975 ر.س.", "Enter an amount from 100 to 23,975 SAR.");
    return false;
  };

  /* ---------- V021 digital products ---------- */

  const digitalRows = () => {
    const body = $("main section.orders tbody") || $("main tbody");
    if (!body) return;
    for (const [name, price] of store("digital", [])) {
      const first = body.rows[0];
      const row = first.cloneNode(true);
      const values = ["#—", name, t("لا يوجد بعد", "None yet"), `${t("ر.س", "SAR")} ${price}`, t("جديد", "New"), t("اليوم", "Today")];
      [...row.cells].forEach((cell, index) => { (cell.querySelector(".pill") || cell.lastElementChild || cell).textContent = values[index]; });
      first.before(row);
    }
  };
  const sell = (kind) => form(kind, [[t("اسم المنتج الرقمي", "Digital product name")], [t("السعر بالريال", "Price in SAR"), { inputMode: "numeric" }]], t("إضافة", "Add"), ([name, price]) => {
    if (!Number.isFinite(Number(price)) || Number(price) <= 0) return say("السعر رقم أكبر من صفر.", "The price must be a number above zero.");
    keep("digital", [...store("digital", []), [name, price]].slice(-4));
    const body = $("main section.orders tbody") || $("main tbody");
    const row = body.rows[0].cloneNode(true);
    const values = ["#—", name, t("لا يوجد بعد", "None yet"), `${t("ر.س", "SAR")} ${price}`, t("جديد", "New"), t("اليوم", "Today")];
    [...row.cells].forEach((cell, index) => { (cell.querySelector(".pill") || cell.lastElementChild || cell).textContent = values[index]; });
    body.rows[0].before(row);
    say("أضيف المنتج الرقمي إلى العرض.", "Digital product added to the demo.");
  });
  const kinds = () => [t("خدمة رقمية عبر API", "Digital service via API"), t("شحن وباقات", "Top-ups and bundles"), t("منتج رقمي (أكواد)", "Digital product (codes)")];
  act("V021", "button.sell", () => choose(t("بيع خدمة رقمية", "Sell a digital service"), kinds().map((kind) => [kind, () => sell(kind)])));
  act("V021", "main button:not(.sell):not(.view):not(.more)", (element) => sell(element.querySelector("strong, b, h3")?.textContent || demo().label(element)),
    { text: [/API/, /Top-ups|شحن|الشحن/, /codes|أكواد|اكواد/] });
  act("V021", "main button.view", (element) => {
    const section = element.closest("section");
    sheet(section.querySelector("h2")?.textContent ?? "", (body) => {
      for (const text of rowsAsText($("table", section))) make("p", text, body);
    });
  });
  act("V021", "button.more", (element) => {
    const row = element.closest("tr");
    const name = row?.cells[0]?.lastElementChild?.textContent ?? "";
    choose(name, [
      [t("إيقاف / تفعيل", "Stop or start"), () => {
        const pill = row.querySelector(".pill");
        const off = pill.dataset.demoOff !== "1";
        pill.dataset.demoWas ??= pill.textContent;
        pill.dataset.demoOff = off ? "1" : "0";
        pill.textContent = off ? t("متوقف", "Stopped") : pill.dataset.demoWas;
        say("تغيّرت الحالة في العرض.", "Status changed in the demo.");
      }],
      [t("عرض التفاصيل", "View details"), () => sheet(name, (body) => { for (const cell of [...row.cells].slice(1, 4)) make("p", cell.textContent.trim(), body); })],
    ]);
  });

  /* ---------- V030-V034 investment ---------- */

  const investorRows = () => $$("main tbody tr");
  const declined = (status) => {
    if (!status) return;
    status.className = "status";
    status.textContent = t("مرفوض", "Declined");
  };
  act(["V033", "V034"], "main button", (element) => {
    const column = /^(Type|النوع)/.test(demo().label(element)) ? 1 : /^(Status|الحالة)/.test(demo().label(element)) ? 3 : 2;
    const value = (row) => row.cells[column].lastElementChild.textContent.trim();
    const all = t("الكل", "All");
    choose(demo().label(element).split("·")[0].trim(), [all, ...new Set(investorRows().map(value))].map((label) => [label, () => {
      for (const row of investorRows()) row.hidden = label !== all && value(row) !== label;
      element.textContent = `${demo().label(element).split("·")[0].trim()} · ${label}`;
      say("صُفّيت القائمة.", "List filtered.");
    }]));
  }, { text: [/^(Type|Status|Investment range) ·/, /^(النوع|الحالة|نطاق الاستثمار) ·/] });
  act(["V033", "V034"], "main button", () => {
    for (const row of investorRows()) row.hidden = false;
    say("تظهر كل الطلبات التجريبية.", "All sample requests are shown.");
  }, { text: words("View all", "عرض الكل"), see: "#demo-note" });
  act(["V033", "V034"], "main button", () => say("كل الطلبات التجريبية في صفحة واحدة.", "All sample requests fit on one page."),
    { text: words("Next", "التالي"), see: "#demo-note" });
  act("V034", "dialog button", () => message($("dialog .identity h3").textContent), { text: words("Message investor", "مراسلة المستثمر") });
  act("V034", "dialog button", () => {
    const name = $("dialog .identity h3").textContent;
    choose(t("رفض طلب الاستثمار؟", "Decline this investment request?"), [[t("نعم، ارفض", "Yes, decline"), () => {
      const at = store("investor", 0);
      keep("declined", [...new Set([...store("declined", []), at])]);
      declined($("dialog .drawer-header .status"));
      declined($(".status", investorRows()[at]));
      say("رُفض الطلب في العرض التجريبي.", "Request declined in the demo.");
    }]]);
  }, { text: words("Decline request", "رفض الطلب") });

  /* ---------- V036 chats ---------- */

  const bubble = (text) => {
    const talk = $(".talk");
    if (!talk) return;
    const list = $("ol, ul, .msgs, .messages", talk);
    const item = make(list?.matches("ol, ul") ? "li" : "p", text, list || talk);
    paint(item, { padding: "8px 12px", borderRadius: "12px", background: "#efe9f7", color: "#1a144f", width: "fit-content", maxWidth: "90%", marginInlineStart: "auto", listStyle: "none" });
    item.scrollIntoView({ block: "nearest" });
  };
  act("V036", "button.at", (element) => {
    const name = element.classList.contains("at-camera") ? "sample-image.png" : element.classList.contains("at-link") ? "https://example.com/sample" : "sample-file.pdf";
    choose(demo().label(element), [[`${t("إرفاق ملف تجريبي", "Attach the sample")}: ${name}`, () => {
      bubble(name);
      say("أضيف المرفق التجريبي. لم يُرفع أي شيء.", "Sample attachment added. Nothing was uploaded.");
    }]]);
  });
  act("V036", "button.sq", (element) => {
    if (/Search|بحث/.test(demo().label(element))) {
      return form(t("بحث في المحادثة", "Search in this chat"), [[t("كلمة البحث", "Search word")]], t("بحث", "Search"), ([word]) => {
        const found = $$(".talk li, .talk p").filter((item) => !item.children.length && item.textContent.toLowerCase().includes(word.toLowerCase()));
        found[0]?.scrollIntoView({ block: "center" });
        say(`عدد النتائج: ${found.length}`, `Results: ${found.length}`);
      });
    }
    const name = $("#talk-name").textContent;
    return choose(name, [
      [t("ملاحظات عن المحادثة", "Notes about this chat"), () => notes(name)],
      [t("تنزيل المحادثة (تجريبي)", "Download the chat (sample)"), () => download("sample-chat.txt", $$(".talk li, .talk p").map((item) => item.textContent.trim()))],
    ]);
  });
  demo().routes({ rules });

  /* ---------- what each page needs once it is loaded ---------- */

  addEventListener("load", () => {
    const now = demo();
    if (now.frames[now.frame]?.area !== "Vendor") return;
    const unlockField = (input) => {
      input.disabled = false;
      input.removeAttribute("aria-disabled");
      input.removeAttribute("aria-describedby");
    };
    /* The header search of every Vendor screen leads to the results. */
    for (const input of $$("header input[type=search], header input:not([type]), header input[type=text]")) {
      if (input.closest("main")) continue;
      unlockField(input);
      input.readOnly = false;
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || !input.value.trim()) return;
        event.preventDefault();
        now.go("W031");
      });
    }
    if (now.frame === "V002") {
      const radios = $$("input[name=account]");
      /* Only the chosen card shows the design's round mark. */
      const mark = () => radios.forEach((radio) => { radio.className = radio.checked ? "dot" : "sr"; });
      for (const radio of radios) {
        unlockField(radio);
        radio.addEventListener("change", mark);
        paint(radio.closest(".kind"), { cursor: "pointer" });
      }
      /* The page draws the speech bubble of the WhatsApp sign without its phone. */
      const phone = document.createElementNS("http://www.w3.org/2000/svg", "path");
      phone.setAttribute("d", "M9 8.4c-.5 3.8 2.8 7.1 6.6 6.6");
      phone.setAttribute("stroke-width", "2.8");
      $(".help-button svg").append(phone);
      const reason = $("#kind-reason");
      if (reason) reason.textContent = t("اختر نوع الحساب. بيانات تجريبية.", "Choose an account type. Sample data.");
    }
    if (now.frame === "V036") {
      document.addEventListener("click", (event) => {
        if (!event.target.closest?.("button.send")) return;
        const input = $("#compose");
        if (input && !input.value.trim()) {
          input.focus();
          say("اكتب رسالتك أولاً.", "Write your message first.");
        }
      }, true);
    }
    if (now.frame === "V013" || now.frame === "V014") for (const [name, city] of store("customers", [])) addCustomer(name, city);
    if (now.frame === "V016") {
      drawCoupons();
      const note = document.getElementById("n-save");
      if (note) note.textContent = t("بيانات تجريبية: تبقى الكوبونات في هذا المتصفح.", "Sample data: coupons stay in this browser.");
    }
    if (now.frame === "V019") {
      const input = $("#amount");
      if (input) {
        unlockField(input);
        input.inputMode = "numeric";
        input.addEventListener("input", summary);
      }
    }
    const size = $("main .pager .size select");
    if (size) {
      unlockField(size);
      for (const count of [25, 50]) size.append(new Option(count, count));
      size.addEventListener("change", () => perPage(size.value));
      if (!$("[aria-describedby~=pager-note]")) $("#pager-note").hidden = true;
    }
    if (now.frame === "V021") digitalRows();
    if (now.frame === "V033" || now.frame === "V034") {
      for (const input of $$("main input[type=search]")) {
        unlockField(input);
        input.addEventListener("input", () => {
          const word = input.value.trim().toLowerCase();
          for (const row of investorRows()) row.hidden = !!word && !row.cells[0].textContent.toLowerCase().includes(word);
        });
      }
      /* The chosen request and the declined ones are kept by row: the names differ by language. */
      for (const at of store("declined", [])) declined($(".status", investorRows()[at]));
      const at = store("investor", 0);
      const row = investorRows()[at];
      if (now.frame === "V034" && row) {
        const name = row.cells[0].lastChild.textContent.trim();
        const heading = $("dialog .identity h3");
        if (heading) heading.textContent = name;
        const mark = $("dialog .identity .avatar");
        if (mark) mark.textContent = name[0];
        const status = $("dialog .drawer-header .status");
        const listed = $(".status", row);
        if (status && listed) {
          status.className = listed.className;
          status.textContent = listed.textContent;
        }
        /* Type, expected amount and date of the chosen row. */
        const facts = $$("dialog .facts dd");
        for (const [fact, column] of [[1, 1], [2, 2], [4, 4]]) {
          if (facts[fact]) facts[fact].innerHTML = row.cells[column].lastElementChild.innerHTML;
        }
      }
      document.addEventListener("click", (event) => {
        const chosen = event.target.closest?.("main tbody tr");
        if (chosen && event.target.closest("button")) keep("investor", investorRows().indexOf(chosen));
      }, true);
    }
  }, { once: true });
})();
