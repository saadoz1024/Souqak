/* Joins the separate Souqak screens into one clickable demo. Sample data only: no requests, nothing leaves the browser.
   Route files call SouqakDemo.routes({ rules, open, enter, behind }). See tools/demo/README.md. */
(() => {
  "use strict";
  const frames = window.SOUQAK_DEMO_FRAMES;
  const KEY = "souqak-demo";
  const rules = [];
  const open = {};
  const enter = {};
  const behind = {};

  /* State shared by all screens until the browser tab is closed. */
  const read = () => {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const save = (change) => {
    const next = { ...read(), ...change };
    try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* the demo still works without memory */ }
    return next;
  };

  /* Which frame and language the address shows. A page may change its own address, so it is read each time. */
  const same = (href, query) => {
    const url = new URL(href, location.origin);
    if (url.pathname !== location.pathname) return -1;
    let score = 0;
    for (const [name, value] of url.searchParams) {
      if (query.get(name) === value) score += name === "lang" ? 1 : 2;
      else if (name !== "lang") return -1;
      else if (query.has("lang")) return -1;
    }
    return score;
  };
  const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1);
  const here = () => {
    const query = new URLSearchParams(location.search);
    let best = { frame: "", lang: "ar", score: -1 };
    for (const [frame, item] of Object.entries(frames)) {
      for (const lang of ["ar", "en"]) {
        const score = same(item[lang], query) + (query.get("demo") === frame ? 0.5 : 0);
        if (score >= 0 && score > best.score) best = { frame, lang, score };
      }
    }
    /* Gallery links may leave out frame=, and tab states have their own file: a folder with one frame is that frame. */
    if (!best.frame) {
      const mine = Object.keys(frames).filter((frame) =>
        folder(new URL(frames[frame].ar, location.origin).pathname) === folder(location.pathname));
      if (mine.length === 1) best.frame = mine[0];
    }
    if (query.has("lang")) best.lang = query.get("lang") === "en" ? "en" : "ar";
    if (!best.frame && location.pathname.endsWith("-en.html")) best.lang = "en";
    return best;
  };
  const landed = here();
  let current = landed.frame;
  let lang = landed.lang;
  const t = (ar, en) => (lang === "en" ? en : ar);

  const productReviewSteps = new Set(["V057", "V058", "V061", "V059"]);
  const address = (frame, language = lang) => {
    const item = frames[frame];
    if (!item) throw Error(`Unknown frame ${frame}`);
    const url = new URL(item[language], location.origin);
    url.searchParams.set("demo", frame);
    if (productReviewSteps.has(frame) && (current === "V056" || productReviewSteps.has(current)) &&
        new URLSearchParams(location.search).get("review") === "product") url.searchParams.set("review", "product");
    return url.pathname + url.search;
  };
  let leaving = false;
  const go = (frame, language) => {
    leaving = true;
    save({ from: current });
    location.assign(address(frame, language));
  };

  /* Rules */
  const label = (element) =>
    (element.getAttribute("aria-label") || element.innerText || element.textContent || element.value || "").replace(/\s+/g, " ").trim();
  const applies = (rule) => {
    const from = [].concat(rule.from);
    const inFrame = from.includes(current) || from.includes("*") || from.includes(`*${frames[current]?.area}`);
    return inFrame && !(rule.not && [].concat(rule.not).includes(current)) && (!rule.when || rule.when(demo));
  };
  const matches = (rule, element) => {
    if (!rule.text) return true;
    const found = label(element);
    return [].concat(rule.text).some((text) => (text instanceof RegExp ? text.test(found) : text === found));
  };
  const find = (target) => {
    if (!(target instanceof Element)) return null;
    for (const rule of rules) {
      if (rule.native || !applies(rule) || !outside(target)) continue;
      const element = target.closest(rule.on);
      if (element && matches(rule, element)) return { rule, element };
    }
    return null;
  };
  /* The guide is not part of any screen, so no rule reaches into it. */
  const outside = (element) => !element.closest("#souqak-demo-guide");
  const elements = (rule) => [...document.querySelectorAll(rule.on)].filter((element) => outside(element) && matches(rule, element));

  /* A control that has somewhere to go in the demo is no longer unavailable. */
  const unlock = () => {
    for (const rule of rules) {
      if (rule.native || !applies(rule)) continue;
      for (const element of elements(rule)) {
        /* Drawn menu entries that were never controls become links for the keyboard too. */
        if (!element.matches("a[href],button,input,select,summary,label") && !element.hasAttribute("tabindex")) {
          element.tabIndex = 0;
          if (!element.hasAttribute("role")) element.setAttribute("role", "link");
          element.style.cursor = "pointer";
        }
        if (!element.disabled && element.getAttribute("aria-disabled") !== "true") continue;
        element.disabled = false;
        element.removeAttribute("aria-disabled");
        const reasons = (element.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
        element.removeAttribute("aria-describedby");
        element.removeAttribute("title");
        for (const id of reasons) {
          const used = [...document.querySelectorAll("[aria-describedby]")].some((other) =>
            other.getAttribute("aria-describedby").split(/\s+/).includes(id));
          const reason = document.getElementById(id);
          if (reason && !used) reason.hidden = true;
        }
      }
    }
  };

  const follow = (rule, element, event) => {
    if (rule.run && rule.run(element, demo, event) === false) return;
    const to = typeof rule.to === "function" ? rule.to(element, demo) : rule.to;
    if (rule.back && read().from && read().from !== current) return go(read().from);
    if (to) go(to);
  };
  const click = (event) => {
    if (event.defaultPrevented && event.type === "submit") return;
    if (event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const hit = find(event.target);
    if (!hit) return language(event);
    if (hit.rule.after) {
      setTimeout(() => {
        if (!hit.rule.ok || hit.rule.ok(demo)) follow(hit.rule, hit.element, event);
      }, 0);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    follow(hit.rule, hit.element, event);
  };
  /* The page's own language link keeps the frame that is open. */
  const language = (event) => {
    const link = event.target instanceof Element && event.target.closest("a[href]");
    if (!link || !current) return;
    const url = new URL(link.href, location.href);
    const other = lang === "en" ? "ar" : "en";
    const target = new URL(frames[current][other], location.origin);
    if (url.pathname !== target.pathname || url.searchParams.get("lang") !== target.searchParams.get("lang")) return;
    if (url.pathname === location.pathname && !url.searchParams.has("lang")) return;
    for (const [name, value] of target.searchParams) if (name !== "lang" && url.searchParams.has(name) && url.searchParams.get(name) !== value) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    go(current, other);
  };

  /* The second press of a double click or double tap does not count: not on a button with words, not on whatever takes that
     button's place, and not on the page that it opened. Quick presses that are meant still count: plus, minus, arrows, hearts,
     switches, fields, next and previous, and a button that sorts. On a new page only a heart, a plus, a minus or an arrow counts
     right after another one. A bin or a cross counts once: its row is gone, and the next row's one lies there. A press by the keyboard or by a script is never a double click. */
  const PRESS = "souqak-demo-press";
  const opened = `${Date.now()} ${Math.random()}`;
  const pressable = (target) => target.closest(`${CONTROLS},[tabindex]`) ?? target;
  const MANY = "input,select,textarea,label,summary,[role=switch],[role=checkbox],[role=radio],[role=tab],[role=slider],[aria-pressed],[aria-expanded]";
  const spoken = (control) => {
    const named = (control.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || "").join(" ").trim();
    return named || label(control);
  };
  const removes = (control) => /\b(remove|delete)\b|إزالة|حذف/i.test(spoken(control)) && !/favourites|المفضلة/i.test(spoken(control));
  const repeats = (control) => {
    if (control.matches(MANY)) return true;
    const name = spoken(control);
    if (removes(control)) return false;
    if (/basket|cart|سلة/i.test(name)) return false;
    return !/\p{L}{2}/u.test(control.textContent) || /^(next|previous|التالي|السابق|sort by|star rating|ترتيب حسب|نجمة التقييم)/i.test(name);
  };
  const quick = (control) => control.matches("button") && !/\p{L}{2}/u.test(control.textContent)
    && /favourites|quantity|^(next|previous)|المفضلة|الكمية|التالي|السابق/i.test(spoken(control));
  let pressed = null;
  const twice = (event) => {
    if (!event.isTrusted || !event.detail || event.button > 0 || !(event.target instanceof Element) || !outside(event.target)) return;
    const control = pressable(event.target);
    /* A press on a label is followed at once by one on its field. */
    if (pressed && control.matches("input") && [...(control.labels ?? [])].some((own) => own.contains(pressed))) return;
    let before = {};
    try { before = JSON.parse(sessionStorage.getItem(PRESS)) || {}; } catch { /* nothing kept */ }
    const now = { at: Date.now(), page: opened, x: event.clientX, y: event.clientY, quick: quick(control) };
    const after = now.at - before.at;
    const near = Math.hypot(now.x - before.x, now.y - before.y) < 30;
    const again = near && (before.page !== opened ? after < 600 && !(before.quick && now.quick)
      : after < 500 && (leaving || (control === pressed ? !repeats(control) : removes(pressed) || (!control.matches(MANY) && !repeats(control)))));
    if (!again) {
      try { sessionStorage.setItem(PRESS, JSON.stringify(now)); } catch { /* nothing kept */ }
      pressed = control;
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    /* A burst of presses on one button is one press, however long it lasts: only a pause makes the next one count.
       After a new page the wait is not made longer. */
    if (before.page === opened && !leaving) {
      try { sessionStorage.setItem(PRESS, JSON.stringify({ ...before, at: now.at })); } catch { /* nothing kept */ }
    }
    /* A second tap on a heart can come before the page that the first one opens stands: still on the old page, or on the
       unfinished new one (early.js). It then counts for the heart that stands there once the new page is ready. */
    if (before.quick && (before.page === opened ? leaving && now.quick : !demo.ready)) early.owe(now.x, now.y);
  };
  const early = window.SOUQAK_DEMO_EARLY;
  const pay = () => {
    for (const { x, y } of early.take()) {
      const there = document.elementFromPoint(x, y);
      const control = there && outside(there) && pressable(there);
      if (control && quick(control)) control.click();
    }
  };
  /* A key between two presses, such as Escape on a window, means that both were meant. */
  const meant = (event) => {
    if (!event.isTrusted) return;
    try { sessionStorage.removeItem(PRESS); } catch { /* nothing kept */ }
  };

  /* Demo guide: where to start, and every screen for those who look for one. */
  const starts = [["W001", "المتسوق", "Shopper"], ["V002", "حساب جديد", "New account"], ["V010", "البائع", "Vendor"], ["S001", "المورد", "Supplier"], ["F001", "المصنع", "Factory"], ["I001", "المستثمر", "Investor"]];
  const guide = () => {
    const host = document.createElement("div");
    host.id = "souqak-demo-guide";
    const button = document.createElement("button");
    button.type = "button";
    const dialog = document.createElement("dialog");
    const words = () => {
      host.lang = lang;
      host.dir = lang === "ar" ? "rtl" : "ltr";
      button.textContent = t("دليل العرض", "Demo guide");
      dialog.setAttribute("aria-label", button.textContent);
    };
    words();
    const line = (tag, text, parent) => {
      const element = document.createElement(tag);
      element.textContent = text;
      parent.append(element);
      return element;
    };
    const draw = () => {
      dialog.replaceChildren();
      const head = line("div", "", dialog);
      line("strong", t("عرض سوقك التجريبي", "Souqak demo"), head);
      const close = line("button", t("إغلاق", "Close"), head);
      close.type = "button";
      close.addEventListener("click", () => dialog.close());
      line("p", t("بيانات تجريبية فقط، ولا يُرسل أي شيء. لا تكتب كلمة مرور حقيقية ولا رقم بطاقة حقيقيًا.", "Sample data only. Nothing is sent. Do not type a real password or card number."), dialog);
      const again = line("button", t("ابدأ من جديد", "Start again"), dialog);
      again.type = "button";
      again.addEventListener("click", () => {
        try {
          /* Only what the demo and its screens keep (souqak-s003-quote and the like), never the real app's own data. */
          for (const key of Object.keys(sessionStorage)) if (key === KEY || /^souqak-[wvsfi]\d{3}-/.test(key)) sessionStorage.removeItem(key);
        } catch { /* nothing kept */ }
        location.assign(`/demo-app/${lang === "en" ? "en" : "index"}.html`);
      });
      const list = (entries, parent) => {
        const items = line("ul", "", parent);
        for (const [frame, text] of entries) {
          const link = line("a", text, line("li", "", items));
          link.href = address(frame);
          if (frame === current) link.setAttribute("aria-current", "page");
        }
      };
      list(starts.map(([frame, ar, en]) => [frame, t(ar, en)]), dialog);
      line("a", t("اختر من أين تبدأ", "Choose where to start"), dialog).href = `/demo-app/start-${lang}.html`;
      const all = line("details", "", dialog);
      line("summary", t("كل الشاشات", "All screens"), all);
      for (const [first, ar, en] of starts) {
        /* The steps of a new account stand with their own area. */
        if (first === "V002") continue;
        line("h2", t(ar, en), all);
        list(Object.entries(frames).filter(([, item]) => item.area === frames[first].area)
          .sort(([a], [b]) => a.localeCompare(b)).map(([frame, item]) => [frame, t(item.titleAr, item.title)]), all);
      }
    };
    button.addEventListener("click", () => { draw(); dialog.showModal(); });
    /* A tap beside the panel closes it. The browser reports it as a click on the dialog itself, like one on its own edge. */
    dialog.addEventListener("click", (event) => {
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (event.target === dialog && !inside) dialog.close();
    });
    host.append(button, dialog);
    document.documentElement.append(host);
    /* Coming back with the browser must not show the guide still open. */
    addEventListener("pageshow", () => dialog.close());
    return { button, words };
  };

  /* The guide button floats over the page, so it must never be the only thing between a person and a control. */
  const CONTROLS = "a[href],button,input,select,textarea,summary,label,[role=button],[role=tab],[role=link],[role=menuitem]";
  const ROOM = 72;
  let added = 0;
  const stuck = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (/fixed|sticky/.test(getComputedStyle(node).position)) return true;
    }
    return false;
  };
  const place = (button, corner) => {
    button.style.insetBlockEnd = "";
    button.style.insetInlineStart = corner === "end" ? "auto" : "";
    button.style.insetInlineEnd = corner === "end" ? "12px" : "";
  };
  const clear = (button) => {
    place(button, "start");
    if (getComputedStyle(button).position === "static") {
      if (added) document.body.style.marginBlockEnd = "";
      added = 0;
      return;
    }
    const controls = [...document.body.querySelectorAll(CONTROLS)];
    const home = button.getBoundingClientRect();
    const beside = (box) => box.width > 0 && box.height > 0 && box.right > home.left && box.left < home.right;
    /* Room below the last control, only where the page does not already leave it. */
    let lowest = -Infinity;
    for (const element of controls) {
      const box = element.getBoundingClientRect();
      if (beside(box) && !stuck(element)) lowest = Math.max(lowest, box.bottom + scrollY);
    }
    const free = document.scrollingElement.scrollHeight - added - lowest;
    const need = Math.max(0, Math.ceil(ROOM - free));
    if (need !== added) {
      added = need;
      document.body.style.marginBlockEnd = need ? `${need}px` : "";
    }
    /* It never rests on a control: it moves up, or else to the other corner. A phone is narrow, so there it takes the
       corner with the shorter way up and may lie on the edge of a tall area, such as a place to drop files. A phone form can
       be full of fields: with no free place near, it lies on the end of a wide field, which stays usable, never on a button.
       It moves away from a message that stays on screen at any width, and comes back when the message goes. */
    const wide = innerWidth >= 700;
    const messages = [...document.body.querySelectorAll("[role=status],[role=alert]")].filter((message) =>
      message.textContent.trim() && message.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && stuck(message));
    const tall = (element, box) => !wide && box.height > 120 && !stuck(element);
    const field = (element, box) => element.matches("label") || (box.width > 240 && element.matches("select,textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit])"));
    const covered = (fields) => {
      const own = button.getBoundingClientRect();
      return [...controls, ...messages].find((element) => {
        const box = element.getBoundingClientRect();
        const left = Math.max(box.left, own.left), right = Math.min(box.right, own.right);
        const top = Math.max(box.top, own.top), bottom = Math.min(box.bottom, own.bottom);
        if (right <= left || bottom <= top) return false;
        if (messages.includes(element)) return true;
        if (tall(element, box) || (fields && field(element, box))) return false;
        const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).find(outside);
        return !!hit && element.contains(hit);
      });
    };
    /* How far up it may go, and whether it may lie on a wide field. */
    for (const [highest, fields] of wide ? [[0.7, false]] : [[0.3, false], [0.7, true]]) {
      let best = null;
      /* The words of a field begin at its start, so its end comes first. */
      for (const corner of fields ? ["end", "start"] : ["start", "end"]) {
        place(button, corner);
        let lift = 0;
        for (let tries = 0; tries < 12; tries++) {
          const under = covered(fields);
          if (!under) {
            if (wide || !lift) return;
            if (!best || lift < best.lift) best = { corner, lift };
            break;
          }
          lift = innerHeight - under.getBoundingClientRect().top + 8;
          if (lift > innerHeight * highest) break;
          button.style.insetBlockEnd = `${lift}px`;
        }
      }
      if (best) {
        place(button, best.corner);
        button.style.insetBlockEnd = `${best.lift}px`;
        return;
      }
    }
    place(button, "start");
  };
  /* The gallery's notes for reviewers: that a page is a preview, that its data is made up, what does not work in it.
     They are not part of the design, so the demo hides them. A screen reader still hears one as the reason of its control.
     The words are compared without Arabic vowel signs. README.md says how to add one. */
  const NOTES = [
    /في (هذه )?المعاينة|من هذه المعاينة|في هذه المراجعة|بنموذج المراجعة|للمعاينة المحلية/,
    /^معاينة(:| فقط| للمراجعة| للتصميم| ببيانات| محلية| اصطناعية| دون )/,
    /^(تحتاج )?هذه (ال)?معاينة/,
    /^(مراجعة|مقارنة) (ببيانات|محلية)|^نسخة (مراجعة|تجريبية)/,
    /(^|[^\s:] )غير (متاح|متاحة|متاحين|متاحتين)( هنا| في هذه الصفحة| في هذا العرض التجريبي|[.:،])/,
    /[^\s:] غير (متاح|متاحة|متاحين|متاحتين)$/,
    /معطلة?:/,
    /بيانات (خيالية|وهمية)|أمثلة.* (خيالية|وهمية)|^شركة خيالية$/,
    /\bin (this |the )?preview\b|\bin (this|the) review\b/i,
    /^(review|design|offline|local|synthetic|read-only) (preview|review|demo|comparison|copy)\b/i,
    /^preview(:| only| with )|^this (is a )?preview\b/i,
    /\b(unavailable|not available)( here\b| on this page\b| in this sample\b|[.,:;])/i,
    /\S (unavailable|not available)$/i,
    /\b(is|are) off:/i,
    /\b(fictional|made-up) data\b|\bare fictional\b|^fictional company$/i,
    /* The demo's own words about itself. They stand once, in the guide and on the start pages, not on every screen. */
    /^(عرض|مثال|نص|نسبة) تجريبية?( ببيانات|[:،])/,
    /^(عرض |استخدم )?ب?بيانات تجريبية([.:،]|$)|[.:] بيانات تجريبية\.?$/,
    /^منحنى توضيحي|^عروض العينة |مثالان فقط|^لا تدخل أي أرقام بطاقات|^في هذا العرض لا |^إجراءات تجريبية\.$|^منتجات تجريبية من متجر /,
    /^(demo|sample (only|text|share))[:.] |^demo with sample data|^this demo (sends|transfers) /i,
    /\bsample (data|details)([.:]|$)/i,
    /^illustrative trend|^sample quotes are |\bare only samples\b|^no card numbers are |^sample actions\.$|^sample products from /i,
  ];
  /* The short message with which a route file answers a click. It is never hidden. */
  const REPLY = '[role=status][style*="fixed"]';
  const isNote = (text) => {
    const plain = text.replace(/[\u064B-\u0652\u0640]/g, "").replace(/\s+/g, " ").trim();
    return NOTES.some((pattern) => pattern.test(plain));
  };
  const quiet = () => {
    const notes = new Set();
    /* The words of an element without the notes inside it. */
    const words = (element) => [...element.childNodes].map((node) =>
      node.nodeType === Node.TEXT_NODE ? node.data : node.nodeType === Node.ELEMENT_NODE && !notes.has(node) ? words(node) : "").join("");
    const holders = new Set();
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) if (texts.currentNode.data.trim()) holders.add(texts.currentNode.parentElement);
    /* From the inside out, so that a button keeps its own words when only the note inside it goes. */
    for (const element of [...holders].reverse()) {
      if (element.matches(`script,style,noscript,option,${CONTROLS}`) || !isNote(words(element)) || element.querySelector(CONTROLS) || element.closest(REPLY)) continue;
      notes.add(element);
      /* A box or footer with nothing else in it goes with its note. A table keeps its cells. */
      for (let box = element.parentElement; box !== document.body && !box.matches(`main,dialog,td,th,${CONTROLS}`); box = box.parentElement) {
        if (words(box).trim() || box.querySelector(`img,${CONTROLS}`)) break;
        notes.add(box);
      }
      /* A table row that is left with its heading only goes too. */
      const row = element.closest("td")?.parentElement;
      if (row && !row.querySelector(CONTROLS) && [...row.cells].every((cell) => cell.matches("th") || !words(cell).trim())) notes.add(row);
    }
    for (const old of document.querySelectorAll("[data-demo-note]")) if (!notes.has(old)) old.removeAttribute("data-demo-note");
    for (const element of notes) if (!element.hasAttribute("data-demo-note")) element.setAttribute("data-demo-note", "");
  };

  /* Built React pages must take over their own markup before it is changed. React marks each element that it takes, but
     some are never its own. So it is done when all are marked, or when the number of marks has stopped growing. */
  const react = !!document.querySelector('script[src*="/_next/"]');
  const hydrated = async () => {
    if (!react) return;
    const marked = (element) => Object.keys(element).some((key) => key.startsWith("__reactFiber"));
    const end = performance.now() + 5000;
    for (let before = 0, same = 0; same < 8 && performance.now() < end; ) {
      const parts = [...document.querySelectorAll("main, main *")].filter((part) => !part.closest("svg"));
      const now = parts.filter(marked).length;
      if (now && now === parts.length) break;
      same = now && now === before ? same + 1 : 0;
      before = now;
      await new Promise((done) => setTimeout(done, 25));
    }
    await new Promise((done) => setTimeout(done, 50));
  };

  /* A screen may lose a note that its setup writes to. That must not stop the whole page: the fault is still reported as a page error. */
  const attempt = async (work) => {
    try { await work(); } catch (fault) { setTimeout(() => { throw fault; }, 0); }
  };

  /* The gallery's own titles are for reviewers; the demo shows the screen's name in the browser tab. */
  const name = () => {
    const item = frames[current];
    if (item) document.title = `${t(item.titleAr, item.title)} | ${t("سوقك", "Souqak")}`;
  };
  const visit = (frame) => {
    current = frame;
    name();
    document.documentElement.dataset.demoFrame = frame;
  };
  /* A page may close its own window, with Escape or a click beside it, and then the screen behind it is the open one.
     It may also open the same window again without loading. Nothing happens on the way to another screen. */
  let over = "";
  const settle = () => {
    if (leaving) return;
    const seen = (frame) => [...document.querySelectorAll(behind[frame][0])].some((element) => element.checkVisibility({ visibilityProperty: true }));
    if (behind[current]) {
      if (seen(current)) over = current;
      else if (over === current) {
        const next = behind[current][1];
        if (typeof next === "function") next(demo);
        else demo.frame = next;
      }
    } else if (over && behind[over][1] === current && seen(over)) demo.frame = over;
  };
  /* Opens the state a frame shows when its page starts without it, for example a drawer. */
  const show = async (steps) => {
    for (const step of steps) {
      for (let wait = 0; wait < 40; wait++) {
        const element = typeof step === "function" ? null : document.querySelector(step);
        if (typeof step === "function") { await attempt(() => step(demo)); break; }
        if (element) { element.click(); break; }
        await new Promise((done) => setTimeout(done, 50));
      }
      await new Promise((done) => setTimeout(done, 30));
    }
  };

  const demo = {
    frames, t, go, address, read, save, label,
    get lang() { return lang; },
    get frame() { return current; },
    set frame(frame) { visit(frame); unlock(); },
    rules,
    routes(area) {
      rules.push(...(area.rules || []));
      /* Two route files may set up the same frame: both count, in file order. */
      for (const [frame, steps] of Object.entries(area.open || {})) open[frame] = [...(open[frame] || []), ...steps];
      Object.assign(behind, area.behind);
      for (const [frame, next] of Object.entries(area.enter || {})) {
        const first = enter[frame];
        enter[frame] = first ? async (demo) => { await attempt(() => first(demo)); await next(demo); } : next;
      }
    },
    elements,
    applies,
    isNote,
    ready: false,
    start() {
      const run = async () => {
        document.documentElement.classList.add("souqak-demo");
        if (current) {
          await hydrated();
          const asked = new URLSearchParams(location.search).get("demo");
          if (open[current] && asked === current) await attempt(() => show(open[current]));
          /* The page's own <html lang> says which language it shows, also after it changes it in place. */
          const shown = () => {
            const own = document.documentElement.lang.slice(0, 2);
            return own === "ar" || own === "en" ? own : lang;
          };
          lang = shown();
          visit(current);
          await attempt(() => enter[current]?.(demo));
          /* The set-up may let the page draw itself again, with its own title. */
          name();
          unlock();
          const { button, words } = guide();
          /* Some pages move between frames without loading a new page. */
          let at = location.href;
          const moved = () => {
            if (location.href === at) return;
            at = location.href;
            const { frame } = here();
            if (frame && frame !== current) { visit(frame); unlock(); }
          };
          let queued = false;
          const later = () => {
            if (queued) return;
            queued = true;
            setTimeout(() => { queued = false; moved(); settle(); unlock(); clear(button); }, 0);
          };
          new MutationObserver(later).observe(document.body, {
            childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "hidden", "class", "open"],
          });
          /* A later task, so that a page's or a route's own click handlers still see the old language. */
          new MutationObserver(() => setTimeout(() => {
            if (shown() === lang) return;
            lang = shown();
            words();
            name();
            unlock();
            clear(button);
          }, 0)).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
          settle();
          /* Coming back with the browser may show the page as it was left. */
          addEventListener("pageshow", () => { leaving = false; later(); });
          addEventListener("popstate", later);
          addEventListener("resize", later);
          /* Scrolling changes nothing but what lies under the button. */
          let placing = 0;
          addEventListener("scroll", () => {
            clearTimeout(placing);
            placing = setTimeout(() => clear(button), 100);
          }, { capture: true, passive: true });
          addEventListener("transitionend", later, true);
          addEventListener("click", () => setTimeout(later, 0), true);
          clear(button);
        }
        document.addEventListener("click", click, true);
        document.addEventListener("keydown", (event) => {
          /* Drawn controls that are not buttons or links get what those give for free: Enter and Space. */
          if ((event.key !== "Enter" && event.key !== " ") || event.repeat) return;
          if (!(event.target instanceof Element) || event.target.matches("a[href],button,input,select,textarea,summary,[contenteditable]")) return;
          const hit = find(event.target);
          if (hit && hit.element === event.target) {
            event.preventDefault();
            event.stopImmediatePropagation();
            hit.element.click();
          }
        }, true);
        demo.ready = true;
        document.documentElement.dataset.demoReady = "1";
        pay();
      };
      /* From the start: the second tap of a double tap may land before the new page has loaded. */
      early.stop();
      addEventListener("click", twice, true);
      addEventListener("keydown", meant, true);
      /* The page is drawn already, so its own title need not show until everything has loaded. */
      if (!react) name();
      /* Hiding only sets an attribute, which React leaves alone, so it need not wait either. A note that is written later is
         hidden before it is drawn. */
      quiet();
      new MutationObserver(quiet).observe(document.body, { childList: true, characterData: true, subtree: true });
      if (document.readyState === "complete") run();
      else addEventListener("load", run, { once: true });
    },
  };
  window.SouqakDemo = demo;
})();
