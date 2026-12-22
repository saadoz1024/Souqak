/* Joins the separate Souqak screens into one clickable demo. Sample data only: no requests, nothing leaves the browser.
   Route files call SouqakDemo.routes({ rules, open, enter }). See tools/demo/README.md. */
(() => {
  "use strict";
  const frames = window.SOUQAK_DEMO_FRAMES;
  const KEY = "souqak-demo";
  const rules = [];
  const open = {};
  const enter = {};
  const query = new URLSearchParams(location.search);

  /* State shared by all screens until the browser tab is closed. */
  const read = () => {
    try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const save = (change) => {
    const next = { ...read(), ...change };
    try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* the demo still works without memory */ }
    return next;
  };

  /* Which frame and language this page shows. */
  const same = (href) => {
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
  const here = () => {
    let best = { frame: "", lang: "ar", score: -1 };
    for (const [frame, item] of Object.entries(frames)) {
      for (const lang of ["ar", "en"]) {
        const score = same(item[lang]) + (query.get("demo") === frame ? 0.5 : 0);
        if (score >= 0 && score > best.score) best = { frame, lang, score };
      }
    }
    if (best.frame && query.has("lang")) best.lang = query.get("lang") === "en" ? "en" : "ar";
    if (!best.frame && location.pathname.endsWith("/en.html")) best.lang = "en";
    return best;
  };
  const { frame: landed, lang } = here();
  let current = landed;
  const t = (ar, en) => (lang === "en" ? en : ar);

  const address = (frame, language = lang) => {
    const item = frames[frame];
    if (!item) throw Error(`Unknown frame ${frame}`);
    const url = new URL(item[language], location.origin);
    url.searchParams.set("demo", frame);
    return url.pathname + url.search;
  };
  const go = (frame, language) => {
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
      if (rule.native || !applies(rule)) continue;
      const element = target.closest(rule.on);
      if (element && matches(rule, element)) return { rule, element };
    }
    return null;
  };
  const elements = (rule) => [...document.querySelectorAll(rule.on)].filter((element) => matches(rule, element));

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

  /* Demo guide: five starting points and every screen. */
  const areas = [["Website", "الموقع", "W001"], ["Vendor", "البائع", "V010"], ["Supplier", "المورد", "S001"], ["Factory", "المصنع", "F001"], ["Investor", "المستثمر", "I001"]];
  const guide = () => {
    const host = document.createElement("div");
    host.id = "souqak-demo-guide";
    host.lang = lang;
    host.dir = lang === "ar" ? "rtl" : "ltr";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = t("دليل العرض", "Demo guide");
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", button.textContent);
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
      line("p", t("بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent."), dialog);
      const again = line("button", t("ابدأ من جديد", "Start again"), dialog);
      again.type = "button";
      again.addEventListener("click", () => {
        try { sessionStorage.clear(); } catch { /* nothing kept */ }
        location.assign(`/demo-app/${lang === "en" ? "en" : "index"}.html`);
      });
      const seen = new Set(read().seen);
      for (const [area, ar, first] of areas) {
        const list = Object.entries(frames).filter(([, item]) => item.area === area);
        const box = line("details", "", dialog);
        box.open = area === frames[current]?.area;
        line("summary", `${t(ar, area)} · ${list.filter(([frame]) => seen.has(frame)).length}/${list.length}`, box);
        const start = line("a", t("ابدأ من هنا", "Start here"), box);
        start.href = address(first);
        const items = line("ul", "", box);
        for (const [frame, item] of list) {
          const link = line("a", `${seen.has(frame) ? "✓ " : ""}${frame} ${t(item.titleAr, item.title)}`, line("li", "", items));
          link.href = address(frame);
          if (frame === current) link.setAttribute("aria-current", "page");
        }
      }
    };
    button.addEventListener("click", () => { draw(); dialog.showModal(); });
    host.append(button, dialog);
    document.documentElement.append(host);
  };

  const visit = (frame) => {
    current = frame;
    document.documentElement.dataset.demoFrame = frame;
    const seen = new Set(read().seen);
    save({ seen: [...seen.add(frame)] });
  };
  /* Opens the state a frame shows when its page starts without it, for example a drawer. */
  const show = async (steps) => {
    for (const step of steps) {
      for (let wait = 0; wait < 40; wait++) {
        const element = typeof step === "function" ? null : document.querySelector(step);
        if (typeof step === "function") { step(demo); break; }
        if (element) { element.click(); break; }
        await new Promise((done) => setTimeout(done, 50));
      }
      await new Promise((done) => setTimeout(done, 30));
    }
  };

  const demo = {
    frames, lang, t, go, address, read, save, label,
    get frame() { return current; },
    set frame(frame) { visit(frame); unlock(); },
    rules,
    routes(area) {
      rules.push(...(area.rules || []));
      Object.assign(open, area.open);
      Object.assign(enter, area.enter);
    },
    elements,
    applies,
    ready: false,
    start() {
      const run = async () => {
        document.documentElement.classList.add("souqak-demo");
        if (current) {
          const asked = query.get("demo");
          if (open[current] && asked === current) await show(open[current]);
          visit(current);
          await enter[current]?.(demo);
          unlock();
          let queued = false;
          new MutationObserver(() => {
            if (queued) return;
            queued = true;
            setTimeout(() => { queued = false; unlock(); }, 0);
          }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-disabled"] });
          guide();
        }
        document.addEventListener("click", click, true);
        document.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" || !(event.target instanceof Element) || event.target.matches("a[href],button,input,select,textarea,summary")) return;
          const hit = find(event.target);
          if (hit && hit.element === event.target) { event.preventDefault(); hit.element.click(); }
        }, true);
        demo.ready = true;
        document.documentElement.dataset.demoReady = "1";
      };
      if (document.readyState === "complete") run();
      else addEventListener("load", run, { once: true });
    },
  };
  window.SouqakDemo = demo;
})();
