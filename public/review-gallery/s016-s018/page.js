// S016 to S018: a new manufacturing request in three steps, sample data only.
"use strict";
{
  const { L, icon, head, num } = Kit;

  // What the person changed stays while the tab is open, so it follows them between steps.
  // Chosen files are never stored: only which sample rows were removed.
  const KEY = "souqak-s016-request";
  let state = {};
  const load = () => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(KEY));
      if (stored && typeof stored === "object" && !Array.isArray(stored)) state = stored;
    } catch { /* damaged or blocked: keep what the page has */ }
  };
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage is off */ } };
  const removed = () => (Array.isArray(state.removed) ? state.removed : []);

  const href = (frame) => `?frame=${frame}&amp;lang=${Frame.lang}`;
  // Plain drawings on a 24 box.
  const draw = (body, cls = "") => `<svg class="k-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.600" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const art = {
    forward: '<path d="M19 12H5m6-6-6 6 6 6"/>',
    back: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    bookmark: '<path d="M6 4.500a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V21l-6-4-6 4Z"/>',
    image: '<path d="M13 3H8a5 5 0 0 0-5 5v8a5 5 0 0 0 5 5h8a5 5 0 0 0 5-5v-5M18 2v7M14.500 5.500h7M3.500 18l4-3.500c1-.8 2-.8 3 0l2 1.500 3-3c1-.9 2.500-.9 3.500 0l2 2"/>',
    upload: '<path d="M14 3H9a3 3 0 0 0-3 3v1m0 6v5a3 3 0 0 0 3 3h6l5-5V6a3 3 0 0 0-3-3h-3M20 15.500h-3a2 2 0 0 0-2 2v3M7 13V3m-3 3 3-3 3 3"/>',
    trash: '<path d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M6 7l1 11a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3l1-11M10 11v5M14 11v5"/>',
    download: '<path d="M7 18H6.500a4.500 4.500 0 0 1-.600-8.960 6 6 0 0 1 11.700-.2A4.500 4.500 0 0 1 17.500 18H17M12 12v9m-3-3 3 3 3-3"/>',
    economy: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="2" d="m9 10 3 3 3.500-4"/>',
    normal: '<rect x="4" y="5" width="16" height="16" rx="4" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="2" d="M8 3v4M16 3v4M7 10h10M10 14v3M13.500 14h2l-1.500 3"/>',
    fast: '<path d="M13 3 6 12.500h6Z" fill="currentColor" stroke="none" opacity=".4"/><path d="M11 21l7-9.500h-6Z" fill="currentColor" stroke="none"/>',
    plain: '<path d="M12 3 20 7v10l-8 4-8-4V7Z" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="2" d="m8 11 7-3.500M8 13.500l2-1"/>',
    gift: '<rect x="4" y="11" width="16" height="10" rx="3" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="2.500" d="M4.500 9.500h15M12 9v12"/><path stroke-width="1.800" d="M12 8C9 8 7.500 7 7.500 5.500S10 3 12 8c2-5 4.500-4 4.500-2.500S15 8 12 8"/>',
    basic: '<rect x="3.500" y="4" width="17" height="17" rx="5" fill="currentColor" stroke="none" opacity=".4"/><path stroke-width="1.800" d="M4 9.500h16M12 4v5.500M10 13.500h4"/>',
  };

  const crumbs = () => `<nav class="crumbs" aria-label="${L("مسار الصفحة", "Breadcrumb")}"><ol>${[L("الصفحة الرئيسية", "Home"), L("الموردين", "Suppliers"), L("مصنع تجريبي", "Sample factory"), L("طلب عرض سعر", "Quote request")]
    .map((name, i) => `<li${i === 3 ? ' aria-current="page"' : ""}>${name}</li>`).join("")}</ol></nav>`;

  const names = [L("نوع المنتج", "Product type"), L("الملفات والتصاميم", "Files and designs"), L("الشحن والتفاصيل", "Shipping and details")];
  // shown: the step the stepper marks. here: the step of this page.
  const stepper = (shown, here) => `<nav class="k-card steps at-${shown}" aria-label="${L("خطوات الطلب", "Request steps")}"><ol>${names.map((name, i) => {
    const state = i + 1 < shown ? "done" : i + 1 === shown ? "now" : "next";
    return `<li class="${state}"><a href="${href(`s01${6 + i}`)}"${i + 1 === here ? ' aria-current="step"' : ""}><span class="dot">${i + 1}</span><span class="name">${name}</span></a></li>`;
  }).join("")}</ol></nav>`;

  const card = (id, title, sub, body, note = "") => `<section class="k-card part" aria-labelledby="${id}"><header class="part-head"><div><h2 id="${id}">${title}</h2><p>${sub}</p></div>${note}</header>${body}</section>`;
  const reason = (id, text) => `<p class="vf-note" id="${id}">${text}</p>`;

  const select = (id, label, options) => `<div class="field"><label for="${id}">${label}</label><span class="pick"><select id="${id}">${options.map((o) => `<option>${o}</option>`).join("")}</select>${icon("down")}</span></div>`;

  // back / next: frame codes. No next means sending, which the preview cannot do.
  const footer = ({ back, next }) => {
    const text = next
      ? L("حفظ المسودة غير متاح في المعاينة.", "Saving a draft is unavailable in this preview.")
      : L("حفظ المسودة وإرسال الطلب غير متاحين في المعاينة.", "Saving a draft and sending the request are unavailable in this preview.");
    const go = `<span>${L("التالي", "Next")}</span>${draw(art.forward, "k-flip")}`;
    return `<div class="actions"><button type="button" class="btn soft" disabled aria-describedby="save-note">${draw(art.bookmark)}<span>${L("حفظ كمسودة", "Save as draft")}</span></button>${reason("save-note", text)}<div class="moves">${back ? `<a class="btn line" href="${href(back)}">${draw(art.back, "k-flip")}<span>${L("العودة", "Back")}</span></a>` : ""}${next ? `<a class="btn main" href="${href(next)}">${go}</a>` : `<button type="button" class="btn main" disabled aria-describedby="save-note">${go}</button>`}</div></div>`;
  };

  const fileArt = () => `<span class="file-art" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round"><path d="M8 7a4 4 0 0 1 4-4h14l10 10v20a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4ZM26 3v6a4 4 0 0 0 4 4h6"/></svg><span>PDF</span></span>`;
  const bin = (name) => `<button type="button" class="tool remove" aria-label="${L("حذف", "Remove")} ${name}">${draw(art.trash)}</button>`;
  // Removing works on the sample rows; focus moves to the next row, or to the heading.
  const wireFiles = () => {
    const list = document.querySelector(".files");
    list.addEventListener("click", (event) => {
      const button = event.target.closest(".remove");
      if (!button) return;
      const row = button.closest("li");
      const next = row.nextElementSibling || row.previousElementSibling;
      const name = row.querySelector(".file-name").textContent;
      load();
      state.removed = [...removed(), Number(row.dataset.file)];
      save();
      row.remove();
      document.getElementById("files-status").textContent = L(`حُذف ${name}`, `${name} removed`);
      const empty = !list.children.length;
      document.getElementById("files-empty").hidden = !empty;
      const target = next ? next.querySelector(".remove") : document.getElementById("files");
      if (!next) target.tabIndex = -1;
      target.focus();
    });
  };

  // A group of large choices, one chosen. options: [value, picture, title, ...lines].
  const choices = (name, label, options, chosen) => `<fieldset class="choice-area"><legend class="vf-sr">${label}</legend><div class="choices ${name}">${options.map(([value, picture, title, ...lines]) => `<label class="choice"><input type="radio" class="vf-sr" name="${name}" value="${value}"${value === chosen ? " checked" : ""}><span class="mark"></span><span class="round">${draw(art[picture])}</span><strong>${title}</strong>${lines.map((line, i) => `<span class="${i === lines.length - 1 ? "quiet" : ""}">${line}</span>`).join("")}</label>`).join("")}</div></fieldset>`;

  const frames = {
    s016: {
      height: 1382,
      render: () => {
        const photos = [L("صورة المنتج 1", "Product picture 1"), L("صورة المنتج 2", "Product picture 2"), L("صورة المنتج 3", "Product picture 3")];
        return `${stepper(1, 1)}
        ${card("kind", names[0], L("اختر نوع المنتج الذي ترغب في تصنيعه", "Choose the type of product you want to manufacture"), `
          <div class="pair kind-pair">${select("category", L("فئة المنتج", "Product category"), [L("كراسي", "Chairs"), L("طاولات", "Tables"), L("ملابس", "Clothing")])}${select("type", L("نوع المنتج", "Product type"), [L("هودي (Hoodie)", "Hoodie"), L("قميص", "T-shirt"), L("كرسي", "Chair")])}</div>
          <fieldset class="photos" aria-describedby="photos-hint"><legend>${L("نوع المنتج", "Product picture")}</legend><p id="photos-hint">${L("اختر أو ارفع صورة توضح شكل المنتج الذي ترغب في تصنيعه", "Choose or upload a picture that shows the product you want to manufacture")}</p>
            <div class="tiles">${photos.map((name, i) => `<label class="tile"><input type="radio" class="vf-sr" name="photo" value="${i}"${i === 2 ? " checked" : ""}><span class="vf-sr">${name}</span><span class="art"></span><span class="mark"></span></label>`).join("")}<button type="button" class="add" disabled aria-describedby="add-note">${draw(art.image)}<span>${L("إضافة صورة", "Add a picture")}</span></button>${reason("add-note", L("رفع الصور غير متاح في المعاينة.", "Uploading pictures is unavailable in this preview."))}</div></fieldset>`)}
        ${card("specs", L("المواصفات", "Specifications"), L("حدد المواصفات المطلوبة للمنتج", "Set the specifications the product needs"), `
          <div class="specs"><div class="field quantity"><label for="quantity">${L("الكمية المطلوبة", "Quantity needed")}</label><input id="quantity" type="text" value="${L("500 قطعة", "500 pieces")}"></div>
          <div class="pair">${select("color", L("اللون", "Colour"), ["black", "white", "grey"])}${select("size", L("المقاس", "Size"), ["xl", "l", "m"])}</div>
          <div class="pair">${select("print", L("الطباعة / التطريز", "Printing / embroidery"), [L("طباعة x DT", "DT x printing"), L("تطريز", "Embroidery"), L("بدون", "None")])}${select("fabric", L("القماش", "Fabric"), [L("قطن تقيل (Heavy Cotton)", "Heavy cotton"), L("قطن خفيف", "Light cotton"), L("بوليستر", "Polyester")])}</div></div>`)}
        ${footer({ next: "s017" })}`;
      },
    },
    s017: {
      height: 1267,
      wire: wireFiles,
      render: () => {
        const first = L("اسم الملف.pdf", "File name.pdf");
        const small = L("32 كيلو بايت", "32 KB");
        const large = L("32 ميجابايت", "32 MB");
        return `${stepper(2, 2)}
        ${card("files", names[1], L("ارفع أي ملفات تساعد المصنع على فهم طلبك بشكل أفضل", "Upload any files that help the factory understand your request"), `
          <div class="drop-area"><button type="button" class="drop" disabled aria-describedby="files-note">${draw(art.upload)}<strong>${L("رفع ملفات التصميم", "Upload design files")}</strong><span>${L(`PNG, JPG, PDF, AI — حد أقصى ${num("25MB")} لكل ملف`, "PNG, JPG, PDF, AI — up to 25MB per file")}</span><span>${L("يمكنك رفع الشعارات، ملفات الطباعة، صور المنتج، والتغليف دفعة واحدة.", "You can upload logos, print files, product pictures and packaging at once.")}</span></button>
          <ul class="files" aria-label="${L("الملفات المرفقة", "Attached files")}">
            <li class="sending" data-file="0">${fileArt()}<div class="file-text"><p><bdi class="file-name">${first}</bdi> · <bdi class="file-size">${small}</bdi></p><div class="upload"><progress max="100" value="90" aria-label="${L("تقدم رفع الملف التجريبي", "Sample upload progress")}"></progress><span>${num("90%")}</span></div></div>${bin(`${first}${L("،", ",")} ${small}`)}</li>
            <li data-file="1">${fileArt()}<div class="file-text"><p class="file-name"><bdi>${first}</bdi></p><p class="file-size">${large}</p></div><button type="button" class="tool" disabled aria-describedby="files-note" aria-label="${L("تنزيل", "Download")} ${first}${L("،", ",")} ${large}">${draw(art.download)}</button>${bin(`${first}${L("،", ",")} ${large}`)}</li>
          </ul>
          <p class="vf-note" id="files-empty" hidden>${L("لا توجد ملفات مرفقة.", "No files attached.")}</p><p class="vf-sr" id="files-status" role="status"></p></div>`,
          reason("files-note", L("رفع الملفات وتنزيلها غير متاحين في المعاينة.", "Uploading and downloading files is unavailable in this preview.")))}
        ${card("more", L("ملاحظات إضافية", "Additional notes"), L("اكتب أي ملاحظات أو تفاصيل إضافية تريد أن يعرفها المصنع عن مشروعك ...", "Write any other notes or details you want the factory to know about your project ..."), `
          <div class="field notes"><label class="vf-sr" for="notes">${L("ملاحظات إضافية", "Additional notes")}</label><textarea id="notes" placeholder="${L("اكتب ملاحظاتك هنا ...", "Write your notes here ...")}"></textarea></div>`)}
        ${footer({ back: "s016", next: "s018" })}`;
      },
    },
    s018: {
      height: 1535,
      // The original's stepper still marks step 2 on this step.
      render: () => `${stepper(2, 3)}
        ${card("ship", names[2], L("حدد مدة التسليم المطلوبة وطريقة الشحن ومعلومات إضافية", "Choose the delivery time, the shipping method and any other details"),
          choices("speed", L("مدة التسليم", "Delivery time"), [
            ["economy", "economy", L("اقتصادي", "Economy"), L("46 - 60 يوم", "46 - 60 days"), L(`${num("-5%")} تكلفة`, `${num("5%")} lower cost`)],
            ["normal", "normal", L("عادي", "Standard"), L("31 - 45 يوم", "31 - 45 days"), L("لا توجد تكلفة إضافية", "No extra cost")],
            ["fast", "fast", L("سريع", "Express"), L("21 - 30 يوم", "21 - 30 days"), L(`${num("+5%")} تكلفة إضافية`, `${num("+5%")} extra cost`)],
          ], "normal"))}
        ${card("pack", L("تغليف وتعبئة", "Packaging"), L("اختر نوع التغليف المطلوب لمنتجاتك", "Choose the packaging your products need"),
          choices("packaging", L("نوع التغليف", "Packaging type"), [
            ["none", "plain", L("بدون تغليف مخصص", "No custom packaging"), L("بدون تغليف خاص", "No special packaging")],
            ["custom", "gift", L("تغليف مخصص", "Custom packaging"), L("تصميم تغليف خاص بعلامتك التجارية", "Packaging designed for your brand")],
            ["basic", "basic", L("تغليف أساسي", "Basic packaging"), L("تغليف قياسي للمصنع", "The factory's standard packaging")],
          ], "custom"))}
        ${card("special", L("ملاحظات ومطالب خاصة (اختياري)", "Notes and special requirements (optional)"), L("أي متطلبات خاصة مثل جودة معينة، فحص قبل الشحن، شهادات مطلوبة ... إلخ", "Any special requirement, such as a quality level, checks before shipping or certificates"), `
          <div class="field notes"><label class="vf-sr" for="requirements">${L("ملاحظات ومطالب خاصة", "Notes and special requirements")}</label><textarea id="requirements" placeholder="${L("اكتب ملاحظاتك هنا ...", "Write your notes here ...")}"></textarea></div>`)}
        ${footer({ back: "s017" })}`,
    },
  };

  const code = frames[Frame.params.get("frame")] ? Frame.params.get("frame") : "s016";
  const frame = frames[code];
  Frame.page({
    menu: "supplier",
    current: "factories",
    height: frame.height,
    title: { ar: "طلب تصنيع جديد", en: "New manufacturing request" },
    body: `<div class="request">${crumbs()}
      ${head(L("طلب تصنيع جديد", "New manufacturing request"), L("يرجى إدخال التفاصيل أدناه، وسيتولى المصنع مراجعة طلبك وإرسال عرض السعر.", "Enter the details below. The factory will review your request and send a quote."))}
      ${frame.render()}
    </div>`,
  });
  if (frame.wire) frame.wire();

  // Puts the kept values on the drawn page. Anything that does not fit is left alone.
  const request = document.querySelector(".request");
  const restore = () => {
    load();
    for (const field of request.querySelectorAll("select, textarea, input")) {
      if (field.type === "radio") {
        if (state[field.name] === field.value) field.checked = true;
        continue;
      }
      const value = state[field.id];
      if (field.tagName === "SELECT") {
        if (Number.isInteger(value) && value >= 0 && value < field.options.length) field.selectedIndex = value;
      } else if (typeof value === "string") field.value = value;
    }
    for (const row of request.querySelectorAll(".files li")) if (removed().includes(Number(row.dataset.file))) row.remove();
    const empty = document.getElementById("files-empty");
    if (empty) empty.hidden = document.querySelector(".files").children.length > 0;
  };
  restore();
  request.addEventListener("input", ({ target }) => {
    load();
    if (target.type === "radio") state[target.name] = target.value;
    else state[target.id] = target.tagName === "SELECT" ? target.selectedIndex : target.value;
    save();
  });
  // On browser Back the browser may put older values into the fields after this script; apply ours again.
  addEventListener("pageshow", restore);
}
