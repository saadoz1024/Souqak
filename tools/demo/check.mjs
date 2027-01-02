// Browser checks for the demo's base (flow.js), one for each fault that was found. walk.mjs checks the route rules.
//   PW_ROOT=<folder with playwright> node tools/demo/check.mjs <folder that holds demo-app>
import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "public");
let chromium;
for (const place of [process.env.PW_ROOT, process.cwd()].filter(Boolean)) {
  for (const name of ["playwright-core", "playwright", "@playwright/test"]) {
    try { chromium ??= createRequire(join(resolve(place), "x.js"))(name).chromium; } catch { /* try the next */ }
  }
}
if (!chromium) throw Error("Set PW_ROOT to a folder whose node_modules has playwright");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const server = http.createServer((request, response) => {
  const file = resolve(root, `.${decodeURIComponent(request.url.split("?")[0])}`);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });

const ready = (page) => page.waitForFunction(() => window.SouqakDemo?.ready, null, { timeout: 8000 });
/* A page on one frame. `rules` is extra route code for this check only; the built files are not changed. */
async function open(frame, lang, { width = 390, height = width < 700 ? 700 : 900, rules, setup, ...more } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...more });
  if (setup) await context.addInitScript(setup);
  const page = await context.newPage();
  if (rules) {
    await page.route("**/_flow/flow.js", async (route) => {
      const body = (await (await route.fetch()).text()).replace("window.SouqakDemo.start();", () => `${rules}\nwindow.SouqakDemo.start();`);
      await route.fulfill({ body, contentType: "text/javascript" });
    });
  }
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${origin}/demo-app/start-en.html`);
  await ready(page);
  await page.goto(origin + (await page.evaluate(([f, l]) => window.SouqakDemo.address(f, l), [frame, lang])));
  await ready(page);
  await page.waitForTimeout(300);
  return { page, errors, context };
}
const state = (page) => page.evaluate(() => ({
  frame: window.SouqakDemo.frame,
  lang: window.SouqakDemo.lang,
  guide: document.querySelector("#souqak-demo-guide > button")?.textContent,
}));
/* The controls the guide button sits on, with the page as it stands. */
const covered = (page) => page.evaluate(() => {
  const own = document.querySelector("#souqak-demo-guide > button");
  const g = own.getBoundingClientRect();
  return [...document.querySelectorAll("a[href],button,input,select,textarea,summary")].filter((element) => {
    if (element === own) return false;
    const box = element.getBoundingClientRect();
    const x = (Math.max(box.left, g.left) + Math.min(box.right, g.right)) / 2;
    const y = (Math.max(box.top, g.top) + Math.min(box.bottom, g.bottom)) / 2;
    return box.width && box.right > g.left && box.left < g.right && box.bottom > g.top && box.top < g.bottom && document.elementFromPoint(x, y) === own;
  }).map((element) => window.SouqakDemo.label(element).slice(0, 30));
});
const atEnd = async (page) => {
  await page.evaluate(() => { document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight; });
  /* The button takes its place 100 ms after the last scroll; measured on a slowed computer, it was there within 400 ms. */
  await page.waitForTimeout(700);
  return covered(page);
};
const expect = (ok, why) => { if (!ok) throw Error(why); };

const checks = {
  "the guide button leaves the last controls of a page free": async () => {
    for (const [frame, lang, width] of [["S003", "ar", 390], ["F003", "en", 320], ["S005", "en", 390], ["V039", "ar", 1440], ["V040", "en", 1440]]) {
      const { page, context } = await open(frame, lang, { width });
      const found = await atEnd(page);
      expect(!found.length, `${frame} ${lang} ${width}: covers ${found.join(", ")}`);
      await context.close();
    }
  },
  "it moves above a control that stays on screen": async () => {
    for (const [frame, lang] of [["S007", "ar"], ["S007", "en"]]) {
      const { page, context } = await open(frame, lang);
      await page.waitForTimeout(400);
      const found = await covered(page);
      expect(!found.length, `${frame} ${lang}: covers ${found.join(", ")}`);
      await context.close();
    }
  },
  "a page that already leaves room gets no second room": async () => {
    const { page, context } = await open("S003", "ar", { rules: 'SouqakDemo.routes({ enter: { S003: () => { document.querySelector("main").style.paddingBlockEnd = "72px"; } } });' });
    const extra = await page.evaluate(() => document.body.style.marginBlockEnd);
    expect(!extra, `body got ${extra} on top of the page's own room`);
    await context.close();
  },
  "built React pages take over before the demo changes them": async () => {
    const frames = ["V027", "V035", "V041", "V045", "V049", "V055"];
    const rules = `SouqakDemo.routes({ enter: Object.fromEntries(${JSON.stringify(frames)}.map((frame) => [frame, () => document.querySelectorAll("main *").forEach((part) => { if (part.childElementCount > 1) part.prepend(document.createElement("i")); })])) });`;
    for (const frame of frames) {
      for (let round = 0; round < 5; round++) {
        const { errors, context } = await open(frame, "ar", { width: 1440, rules });
        expect(!errors.length, `${frame}: ${errors[0]?.slice(0, 90)}`);
        await context.close();
      }
    }
  },
  "a gallery link without frame= keeps the frame and the guide": async () => {
    for (const lang of ["ar", "en"]) {
      const { page, context } = await open("S015", lang, { width: 1440 });
      await page.getByRole("link", { name: lang === "ar" ? "مراسلة المصنع" : "Message the factory" }).click();
      await ready(page);
      const now = await state(page);
      expect(now.frame === "S008" && now.lang === lang && now.guide, `opened ${now.frame || "no frame"} ${now.lang}`);
      await page.goto(`${origin}/demo-app/w046/${lang}-shipped.html`);
      await ready(page);
      expect((await state(page)).frame === "W046", `${lang} order tab has no frame`);
      await context.close();
    }
  },
  "a page that changes its own language takes the demo with it": async () => {
    const { page, context } = await open("F001", "ar", { width: 1440 });
    /* The switch says EN on the Arabic page and the Arabic word on the English one. */
    const change = (words) => page.locator(".vf-lang").filter({ visible: true, hasText: words }).click({ timeout: 4000 });
    await change("EN");
    await page.waitForTimeout(400);
    const now = await state(page);
    expect(now.frame === "F001" && now.lang === "en" && now.guide === "Demo guide", JSON.stringify(now));
    await change("العربية");
    await page.waitForTimeout(400);
    expect((await state(page)).lang === "ar", "did not return to Arabic");
    await context.close();
  },
  "a frame changed without a new page is followed, also with Back": async () => {
    const { page, context } = await open("V001", "ar", { width: 1440 });
    await page.locator('a[href*="frame=v002"]').first().click();
    await page.waitForTimeout(400);
    expect((await state(page)).frame === "V002", `shows ${(await state(page)).frame} on the second step`);
    await page.goBack();
    await page.waitForTimeout(400);
    expect((await state(page)).frame === "V001", "Back did not return to V001");
    await context.close();
  },
  "the guide is closed after Back, gives focus back, and no rule reaches into it": async () => {
    const { page, context } = await open("W001", "en", { rules: 'SouqakDemo.routes({ rules: [{ from: "*", on: "button", to: "W002" }] });' });
    const button = page.locator("#souqak-demo-guide > button");
    await button.click();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    expect((await state(page)).frame === "W001", "a rule took over the guide's button");
    expect(await button.evaluate((element) => document.activeElement === element), "focus did not return");
    await button.click();
    await page.locator("#souqak-demo-guide dialog a").first().click();
    await ready(page);
    await page.goBack();
    await ready(page);
    expect(!(await page.locator("#souqak-demo-guide dialog[open]").count()), "still open after Back");
    await context.close();
  },
};

checks["hidden stays hidden where a page gives it a display of its own"] = async () => {
  const { page, context } = await open("W045", "en");
  const shown = await page.evaluate(() => {
    const note = document.body.appendChild(document.createElement("p"));
    note.style.display = "block";
    note.hidden = true;
    return getComputedStyle(note).display;
  });
  expect(shown === "none", `a hidden note is drawn as ${shown}`);
  await context.close();
};
checks["two files that set up one frame both run"] = async () => {
  const one = (mark) => `SouqakDemo.routes({ open: { W001: [() => { window.opened = (window.opened || "") + "${mark}"; }] }, enter: { W001: () => { window.entered = (window.entered || "") + "${mark}"; } } });`;
  const { page, context } = await open("W001", "en", { rules: one("a") + one("b") });
  const ran = await page.evaluate(() => `${window.opened} ${window.entered}`);
  expect(ran === "ab ab", `ran ${ran}`);
  await context.close();
};

checks["on desktop the guide button covers no control"] = async () => {
  for (const frame of ["V018", "V020", "W022", "W031", "V044", "S007"]) {
    for (const lang of ["ar", "en"]) {
      const { page, context } = await open(frame, lang, { width: 1440 });
      await page.waitForTimeout(300);
      const first = await covered(page);
      const last = await atEnd(page);
      await page.waitForTimeout(200);
      expect(!first.length && !last.length, `${frame} ${lang}: covers ${[...first, ...await covered(page)].join(", ")}`);
      await context.close();
    }
  }
};
/* A tall area and a wide field may lie under its edge on a phone (flow.js, clear). W040 is a window over the guide itself. */
checks["on a phone the guide button covers no button, where the page opens and at its end"] = async () => {
  for (const frame of ["S013", "S008", "F001", "I005", "V007", "V021", "V061", "W001", "W018", "W039"]) {
    for (const lang of ["ar", "en"]) {
      const { page, context } = await open(frame, lang, { height: 844 });
      const buttons = () => page.evaluate(() => {
        const own = document.querySelector("#souqak-demo-guide > button").getBoundingClientRect();
        return [...document.body.querySelectorAll("a[href],button,summary,input,select,textarea")].filter((item) => {
          const box = item.getBoundingClientRect();
          if (box.height > 120 || (box.width > 240 && item.matches("input,select,textarea"))) return false;
          const left = Math.max(box.left, own.left), right = Math.min(box.right, own.right), top = Math.max(box.top, own.top), bottom = Math.min(box.bottom, own.bottom);
          if (right - left < 1 || bottom - top < 1) return false;
          const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).find((element) => !element.closest("#souqak-demo-guide"));
          return !!hit && item.contains(hit);
        }).map((item) => window.SouqakDemo.label(item).slice(0, 30));
      });
      await page.waitForTimeout(300);
      const first = await buttons();
      await atEnd(page);
      await page.waitForTimeout(300);
      const last = await buttons();
      expect(!first.length && !last.length, `${frame} ${lang}: covers ${[...first, ...last].join(", ")}`);
      await context.close();
    }
  }
};
/* A field that holds more than its height moves its own words under the finger instead of the page. */
checks["a swipe that starts at the amount field of S013 scrolls the page"] = async () => {
  for (const lang of ["ar", "en"]) {
    const { page, context } = await open("S013", lang, { hasTouch: true });
    const box = await page.locator("#amount").boundingBox();
    const touch = await context.newCDPSession(page);
    const at = (type, y) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: box.x + box.width / 2, y }] });
    await at("touchStart", box.y + 20);
    for (let step = 1; step <= 10; step++) { await at("touchMove", box.y + 20 - step * 20); await page.waitForTimeout(16); }
    await at("touchEnd");
    await page.waitForTimeout(500);
    expect((await page.evaluate(() => scrollY)) > 40, `${lang}: the page did not move`);
    await context.close();
  }
};
checks["the guide button leaves a message that stays on screen free, and comes back after it"] = async () => {
  for (const [lang, width] of [["ar", 390], ["en", 390], ["ar", 1440], ["en", 1440]]) {
    const { page, context } = await open("W029", lang, { width });
    const places = () => page.evaluate(() => {
      const own = document.querySelector("#souqak-demo-guide > button").getBoundingClientRect(), box = document.querySelector("#toast").getBoundingClientRect();
      return { shown: box.height > 0, over: own.right > box.left && own.left < box.right && own.bottom > box.top && own.top < box.bottom, below: Math.round(innerHeight - own.bottom) };
    });
    const first = await places();
    expect(first.shown && !first.over, `${lang} ${width}: ${first.shown ? "covers the message" : "no message"}`);
    await page.locator("#toast-close").click();
    await page.waitForTimeout(200);
    const then = await places();
    /* Its own place again, unless a control of the page lies there: then it must stand clear of every control. */
    const taken = await page.evaluate(() => {
      const button = document.querySelector("#souqak-demo-guide > button");
      const controls = [...document.body.querySelectorAll("a[href],button,input,select,textarea")];
      const lies = () => {
        const own = button.getBoundingClientRect();
        return controls.some((item) => { const box = item.getBoundingClientRect(); return item.checkVisibility() && box.right > own.left && box.left < own.right && box.bottom > own.top && box.top < own.bottom; });
      };
      const now = button.style.insetBlockEnd;
      if (now && lies()) return false;
      button.style.insetBlockEnd = "";
      const home = lies();
      button.style.insetBlockEnd = now;
      return home;
    });
    expect(!then.shown && (then.below === 12 || taken), `${lang} ${width}: stands ${then.below} px above the bottom after the message`);
    await context.close();
  }
};
checks["Enter and Space work a control that is not a button or link"] = async () => {
  for (const key of ["Enter", " "]) {
    const { page, context } = await open("W001", "en", { width: 1440, rules: 'SouqakDemo.routes({ rules: [{ from: "W001", on: "h1, h2", to: "W002" }] });' });
    await page.locator("h1[tabindex], h2[tabindex]").first().focus();
    await page.keyboard.press(key);
    await page.waitForFunction(() => window.SouqakDemo?.ready && window.SouqakDemo.frame === "W002", null, { timeout: 4000 })
      .catch(() => { throw Error(`${key === " " ? "Space" : key} did nothing`); });
    await context.close();
  }
};
checks["the guide works with the keyboard in both languages"] = async () => {
  for (const [lang, close, side] of [["ar", "إغلاق", "rtl"], ["en", "Close", "ltr"]]) {
    const { page, context } = await open("W001", lang, { width: 1440 });
    const button = page.locator("#souqak-demo-guide > button");
    const inside = () => page.evaluate(() => !!document.activeElement.closest("#souqak-demo-guide dialog"));
    await button.focus();
    await page.keyboard.press("Enter");
    expect(await inside(), `${lang}: focus did not enter the guide`);
    expect(await page.locator("#souqak-demo-guide").getAttribute("dir") === side, `${lang}: wrong direction`);
    expect(await page.getByRole("dialog").getByRole("button", { name: close }).count(), `${lang}: no ${close}`);
    await page.keyboard.press("Escape");
    expect(await button.evaluate((element) => document.activeElement === element), `${lang}: focus did not return`);
    await page.keyboard.press(" ");
    expect(await page.locator("#souqak-demo-guide dialog[open]").count(), `${lang}: Space did not open it`);
    await context.close();
  }
};
checks["the guide's list is closed and plain, Close stays in view, a tap beside the panel closes it"] = async () => {
  for (const [lang, width] of [["ar", 390], ["en", 390], ["ar", 1440], ["en", 1440]]) {
    const at = `${lang} ${width}`;
    const { page, context } = await open("V010", lang, { width });
    const guide = page.locator("#souqak-demo-guide dialog");
    const button = page.locator("#souqak-demo-guide > button");
    await button.click();
    expect(!await guide.locator("details[open]").count(), `${at}: the list is open`);
    await guide.locator("summary").click();
    const words = await guide.innerText();
    expect(!/\d|✓/.test(words), `${at}: a code, a count or a tick in ${words.match(/.*(\d|✓).*/)?.[0]}`);
    expect(await guide.locator("details a").count() === 140, `${at}: ${await guide.locator("details a").count()} screens`);
    await guide.evaluate((dialog) => { dialog.scrollTop = dialog.scrollHeight; });
    const close = guide.getByRole("button", { name: lang === "ar" ? "إغلاق" : "Close" });
    expect(await close.evaluate((element) => { const box = element.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element; }), `${at}: Close scrolled away`);
    const box = await guide.boundingBox();
    await page.mouse.click(box.x + 3, box.y + box.height / 2);
    expect(await guide.evaluate((dialog) => dialog.open), `${at}: a tap on the panel's own edge closed it`);
    await page.mouse.click(box.x + box.width / 2, box.y - 10);
    expect(!await guide.evaluate((dialog) => dialog.open), `${at}: a tap beside the panel did not close it`);
    await button.click();
    await guide.locator("summary").focus();
    await page.keyboard.press("Enter");
    expect(await guide.evaluate((dialog) => dialog.open), `${at}: the keyboard closed the panel`);
    await context.close();
  }
};
checks["the demo opens and moves with browser storage blocked"] = async () => {
  const setup = () => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("blocked", "SecurityError"); } });
  for (const frame of ["W001", "V002", "V010", "S001", "F001", "I001"]) {
    const { page, context } = await open(frame, "en", { width: 1440, setup });
    const now = await state(page);
    expect(now.frame === frame && now.guide, `${frame} opened as ${now.frame}`);
    await page.locator("#souqak-demo-guide > button").click();
    await page.locator("#souqak-demo-guide dialog a[aria-current]").first().click();
    await ready(page);
    await context.close();
  }
};

checks["a route that fails on its page leaves the demo working"] = async () => {
  const { page, context } = await open("W001", "en", { width: 1440, rules: 'SouqakDemo.routes({ rules: [{ from: "W001", on: "h1, h2", to: "W002" }], enter: { W001: () => document.querySelector("#gone").remove() } });' });
  expect((await state(page)).guide, "no guide");
  await page.locator("h1[tabindex], h2[tabindex]").first().click();
  await page.waitForFunction(() => window.SouqakDemo?.ready && window.SouqakDemo.frame === "W002", null, { timeout: 4000 });
  await context.close();
};

let failed = 0;
checks["Start again clears the demo's data and leaves the real app's alone"] = async () => {
  const { page, context } = await open("W001", "en");
  await page.evaluate(() => { sessionStorage.setItem("another-app", "keep"); sessionStorage.setItem("souqak-s003-quote", "{}"); window.SouqakDemo.save({ basket: 1 }); });
  await page.locator("#souqak-demo-guide > button").click();
  /* It ends on the address where it began: only a page without this mark is the new one. */
  await page.evaluate(() => { window.before = true; });
  await page.getByRole("button", { name: "Start again" }).click();
  await page.waitForFunction(() => !window.before && window.SouqakDemo?.ready, null, { timeout: 8000 });
  expect(page.url().endsWith("/demo-app/w001/index.html?lang=en&demo=W001"), `Start again opened ${page.url()}`);
  const kept = await page.evaluate(() => [sessionStorage.getItem("another-app"), sessionStorage.getItem("souqak-s003-quote"), sessionStorage.getItem("souqak-demo")]);
  if (kept[0] !== "keep" || kept[1] !== null || kept[2] !== null) throw Error(`kept ${JSON.stringify(kept)}`);
  await context.close();
};
/* A place on the screen outside a window and not on a control, or nothing when the window fills the screen. */
const beside = (page, box) => page.evaluate((selector) => {
  const box = document.querySelector(selector);
  const edge = box.getBoundingClientRect();
  const full = box.matches("dialog") && edge.width >= innerWidth;
  for (let y = innerHeight - 12; y > 0; y -= 24) for (let x = 12; x < innerWidth; x += 24) {
    const hit = document.elementFromPoint(x, y);
    const outside = full ? hit === box : x < edge.left || x > edge.right || y < edge.top || y > edge.bottom;
    if (hit && outside && !hit.closest("a,button,input,select,label,#souqak-demo-guide")) return [x, y];
  }
  return null;
}, box);
/* Frame, its window, a control behind it, and the frame that this control opens. */
const WINDOWS = [
  ...["W002 #account-panel", "W003 #browse-panel", "W004 #confirm", "W005 #search-panel", "W006 #search-panel", "W007 #search-panel",
    "W008 #cart-panel", "W009 #notice-panel", "W010 #language-panel"].map((item) => [...item.split(" "), ".categories .view-all", "W003"]),
  ["W027", "#viewer", ".add-basket", "W028"],
  ["W030", "#share-box", ".add-basket", "W028"],
  ["V054", ".drawer", "side menu", "V011"],
];
/* These two fill the screen, so nothing is beside them. */
const FULL = ["W027 1440", "W027 390", "V054 390"];
for (const [lang, width] of [["ar", 1440], ["en", 390]]) for (const how of ["Escape", "a click beside it"]) {
  checks[`the page behind a window works after ${how} (${lang} ${width})`] = async () => {
    const wrong = [];
    const one = async ([frame, box, control, to]) => {
      if (how !== "Escape" && FULL.includes(`${frame} ${width}`)) return;
      const { page, context, errors } = await open(frame, lang, { width });
      try {
        const shown = page.locator(box).first();
        expect(await shown.isVisible(), "its window is not open");
        if (how === "Escape") await page.keyboard.press("Escape");
        else {
          const spot = await beside(page, box);
          expect(spot, "no room beside its window");
          await page.mouse.click(...spot);
        }
        await shown.waitFor({ state: "hidden", timeout: 4000 });
        await page.waitForTimeout(300);
        await ready(page);
        if (control === "side menu") {
          if (width < 700) await page.locator("#demo-menu").click({ timeout: 3000 });
          await page.locator(":is(aside,nav) :is(a,button,li)").filter({ hasText: lang === "ar" ? /^\s*الطلبات/ : /^\s*Orders/ }).filter({ visible: true }).first().click({ timeout: 3000 });
        } else await page.locator(control).filter({ visible: true }).first().click({ timeout: 3000 });
        await page.waitForFunction((goal) => window.SouqakDemo?.ready && window.SouqakDemo.frame === goal, to, { timeout: 5000 });
        expect(!errors.length, errors[0]);
      } catch (error) {
        wrong.push(`${frame} (now ${(await state(page).catch(() => ({}))).frame}): ${error.message.split("\n")[0]}`);
      } finally {
        await context.close();
      }
    };
    const left = [...WINDOWS];
    await Promise.all([1, 2, 3].map(async () => { while (left.length) await one(left.shift()); }));
    expect(!wrong.length, wrong.join("; "));
  };
}
/* The same two on the way that a person takes: put in the basket, and publish. Both windows lie over a page that is left with them. */
const press = (page, on, text) => page.locator(on).filter({ hasText: text }).filter({ visible: true }).first().click({ timeout: 4000 });
const at = (page, frame, lang) => page.waitForFunction(([goal, own]) => window.SouqakDemo?.ready && window.SouqakDemo.frame === goal && window.SouqakDemo.lang === own && document.documentElement.lang.startsWith(own), [frame, lang], { timeout: 6000 });
for (const lang of ["ar", "en"]) for (const width of [1440, 390]) {
  checks[`the basket box closed by the page returns to the product (${lang} ${width})`] = async () => {
    for (const how of ["Escape", "beside"]) {
      const { page, context, errors } = await open("W022", lang, { width });
      await press(page, ".add-basket", /./);
      await at(page, "W028", lang);
      await page.waitForTimeout(300);
      if (how === "Escape") await page.keyboard.press("Escape");
      else await page.mouse.click(...(await beside(page, "#added")));
      await at(page, "W022", lang).catch(() => { throw Error(`${how}: did not return to the product`); });
      await press(page, ".add-basket", /./);
      await at(page, "W028", lang);
      expect(!errors.length, errors[0]);
      await context.close();
    }
  };
  checks[`the published box closed by the page opens the product list (${lang} ${width})`] = async () => {
    for (const how of ["Escape", "beside"]) {
      const { page, context, errors } = await open("V057", lang, { width });
      await page.evaluate(() => window.SouqakDemo.go("V059"));
      await at(page, "V059", lang);
      await press(page, "main button", lang === "ar" ? "نشر المنتج" : "Publish product");
      await at(page, "V060", lang);
      await page.waitForTimeout(300);
      if (how === "beside") {
        /* The design does not close this box with a click beside it. It must stay open and usable. */
        await page.mouse.click(...(await beside(page, "#success")));
        await page.waitForTimeout(300);
        expect(await page.locator("#success").isVisible() && (await state(page)).frame === "V060", "a click beside it left a half-closed box");
        await page.locator("#close").click({ timeout: 3000 });
      } else await page.keyboard.press("Escape");
      await at(page, "V056", lang).catch(() => { throw Error(`${how}: did not open the product list`); });
      if (width < 700) await page.locator("#demo-menu").click({ timeout: 3000 });
      await press(page, ":is(aside,nav) :is(a,button,li)", lang === "ar" ? /^\s*الطلبات/ : /^\s*Orders/);
      await at(page, "V011", lang);
      expect(!errors.length, errors[0]);
      await context.close();
    }
  };
}
/* A row's bin or cross removes that row only: at the second press of a double click the next row lies there. */
for (const [frame, row, bin] of [["V058", "li:has(button.pi-remove)", "button.pi-remove"], ["V061", "main tbody tr", "button.op-delete"], ["W007", "#search-panel .history .row", ".row-action"]]) {
  checks[`a double click on a bin or cross removes one row (${frame})`] = async () => {
    for (const lang of ["ar", "en"]) {
      const { page, context } = await open(frame, lang, { width: 1440 });
      const rows = page.locator(row).filter({ visible: true });
      const before = await rows.count();
      const first = page.locator(bin).filter({ visible: true }).first();
      await first.scrollIntoViewIfNeeded();
      const box = await first.boundingBox();
      const spot = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.dblclick(...spot, { delay: 40 });
      await page.waitForTimeout(700);
      expect(before > 2 && (await rows.count()) === before - 1, `${lang}: ${before} rows, then ${await rows.count()}`);
      await page.mouse.click(...spot);
      await page.waitForTimeout(200);
      expect((await rows.count()) === before - 2, `${lang}: a later press did not count, ${await rows.count()} rows`);
      await context.close();
    }
  };
}
/* Head's five points of 23 December: empty boxes, the preview of a new product, quick presses, the basket after Back, the photo. */
const VIEWS = [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]];
checks["product basics displays and clears inline required field errors (V057)"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context, errors } = await open("V057", lang, {
      width,
      setup: () => document.addEventListener("DOMContentLoaded", () => {
        document.querySelector("main input[data-placeholder=example]")?.setAttribute("aria-describedby", "description-tip");
      }),
    });
    try {
      const next = page.getByRole("button", { name: lang === "ar" ? "التالي" : "Next", exact: true });
      const name = page.locator("main input[data-placeholder=example]");
      const category = page.locator("main select:has(option[value=watches])");
      const entered = lang === "ar" ? "مصباح أزرق" : "Blue lamp";
      const checkError = async (field, message) => {
        const result = await field.evaluate(input => {
          const descriptions = (input.getAttribute("aria-describedby") ?? "").split(/\s+/);
          const error = input.closest("label").nextElementSibling;
          return input.getAttribute("aria-invalid") === "true" && document.activeElement === input &&
            descriptions.includes(error?.id) && error.textContent;
        });
        expect(result === message, `${lang} ${width}: missing associated, focused error: ${message}`);
        await at(page, "V057", lang);
      };
      await next.press("Enter");
      await checkError(name, lang === "ar" ? "اكتب اسم المنتج أولًا." : "Enter the product name first.");
      expect((await name.getAttribute("aria-describedby")).split(/\s+/).includes("description-tip"), `${lang} ${width}: the original field description was removed`);
      await name.fill(entered);
      expect(await name.getAttribute("aria-invalid") === null, `${lang} ${width}: name remains invalid`);
      await next.press("Enter");
      await checkError(category, lang === "ar" ? "اختر التصنيف أولًا." : "Choose a category first.");
      await category.selectOption("c3");
      expect(await category.getAttribute("aria-invalid") === null, `${lang} ${width}: category remains invalid`);
      await next.press("Enter");
      await at(page, "V058", lang);
      await page.getByRole("button", { name: lang === "ar" ? "العودة" : "Back", exact: true }).press("Enter");
      await at(page, "V057", lang);
      expect(await name.inputValue() === entered && await category.inputValue() === "c3", `${lang} ${width}: basics did not survive Back`);
      expect(!errors.length, errors[0]);
    } finally {
      await context.close();
    }
  }
};
checks["product shipping review retains width and restores pricing focus (V059)"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context, errors } = await open("V056", lang, { width });
    const action = name => page.locator("main").getByRole("button", { name, exact: true });
    const next = () => action(lang === "ar" ? "التالي" : "Next");
    const back = () => action(lang === "ar" ? "العودة" : "Back");
    try {
      const entry = new URL(page.url());
      entry.searchParams.set("review", "product");
      await page.goto(entry.href);
      await at(page, "V056", lang);
      await page.locator("main a.btn.main").press("Enter");
      await at(page, "V057", lang);
      await page.locator("main input[data-placeholder=example]").fill("Review item");
      await page.locator("main select:has(option[value=watches])").selectOption("c3");
      await next().press("Enter");
      await at(page, "V058", lang);
      await next().press("Enter");
      await at(page, "V061", lang);
      await page.locator("#money-0").fill("41.25");
      await page.locator("#qty").fill("17");
      await next().press("Enter");
      await at(page, "V059", lang);
      const shippingWidth = page.locator("#side-1");
      await shippingWidth.fill("12.5");
      await back().press("Enter");
      await at(page, "V061", lang);
      await page.waitForFunction(() => document.activeElement === document.querySelector("main .pp-primary"));
      expect(await page.locator("#money-0").inputValue() === "41.25" && await page.locator("#qty").inputValue() === "17", `${lang} ${width}: pricing did not survive Back`);
      await next().press("Enter");
      await at(page, "V059", lang);
      expect(await shippingWidth.inputValue() === "12.5", `${lang} ${width}: shipping width did not survive Back`);
      expect(!await page.locator("main .pp-save, main .pp-primary").count(), `${lang} ${width}: a catalog action was exposed in review mode`);
      const counter = page.locator("main .pp-preview .pp-counter");
      const guide = page.locator("#souqak-demo-guide > button");
      expect(!await counter.count(), `${lang} ${width}: empty review preview shows a photo count`);
      expect(!await page.locator("main .pp-preview .pp-dots").count(), `${lang} ${width}: empty review preview shows pagination dots`);
      if (width < 700) {
        expect(await guide.isVisible() && await guide.evaluate(button => {
          const preview = document.querySelector("main .pp-preview");
          return getComputedStyle(button).position === "static" && button.getBoundingClientRect().top >= preview.getBoundingClientRect().bottom;
        }), `${lang} ${width}: the guide overlaps the review preview`);
      }
      entry.searchParams.delete("review");
      await page.goto(entry.href);
      await at(page, "V056", lang);
      await page.evaluate(() => window.SouqakDemo.go("V059"));
      await at(page, "V059", lang);
      const publish = action(lang === "ar" ? "نشر المنتج" : "Publish product");
      expect(await publish.isVisible() && await publish.isEnabled(), `${lang} ${width}: the regular demo lost Publish`);
      expect(await counter.isVisible() && await guide.evaluate(button => getComputedStyle(button).position === "fixed"), `${lang} ${width}: the regular demo lost its photo count or floating guide`);
      expect(await page.evaluate(() => !window.SouqakDemo.read().products && !window.SouqakDemo.read().published), `${lang} ${width}: the catalog changed`);
      expect(!errors.length, errors[0]);
    } finally {
      await context.close();
    }
  }
};
checks["an empty product box has the sign, and clothes of another colour are empty (F002)"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context } = await open("F002", lang, { width });
    await page.waitForFunction(() => document.querySelector("main .pic.small[data-art]"));
    const rows = await page.evaluate(() => [...document.querySelectorAll("main tbody tr")].map((row) => {
      const box = row.querySelector(".pic.small");
      return { navy: /navy|كحلي/i.test(row.querySelector(".spec").lastElementChild.textContent), image: getComputedStyle(box).backgroundImage };
    }));
    expect(rows.length > 1 && rows.every(({ navy, image }) => (navy ? image.includes("_art/") : image.includes("sign.svg"))), `${lang} ${width}: ${JSON.stringify(rows)}`);
    await context.close();
  }
};
checks["the preview of a new product shows what was entered"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context, errors } = await open("V056", lang, { width });
    const name = lang === "ar" ? "مصباح أزرق" : "Blue lamp";
    const next = lang === "ar" ? /^\s*التالي\s*$/ : /^\s*Next\s*$/;
    const card = async (frame, parts) => {
      /* Next stands in the same place on the next page: a press within 0.6 s would be the second one of a double click. */
      await page.waitForTimeout(700);
      const text = await page.locator("aside.pp-preview").textContent();
      expect(parts.every((part) => text.includes(part)) && !text.includes("849"), `${lang} ${width} ${frame}: ${text.replace(/\s+/g, " ").trim().slice(0, 200)}`);
      expect(await page.locator("aside.pp-preview .pp-photo[data-art-empty]").count(), `${lang} ${width} ${frame}: no sign`);
    };
    await page.evaluate(() => window.SouqakDemo.go("V057"));
    await at(page, "V057", lang);
    await card("V057, blank", []);
    await page.locator("main input[data-placeholder=example]").fill(name);
    await page.locator("main select:has(option[value=watches])").selectOption("c3");
    await card("V057", [name]);
    await press(page, "main button", next);
    await at(page, "V058", lang);
    await card("V058", [name]);
    await press(page, "main button", next);
    await at(page, "V061", lang);
    await page.locator("#money-0").fill("86");
    await card("V061", [name, "86.00"]);
    await press(page, "main button", next);
    await at(page, "V059", lang);
    await card("V059", [name, "86.00"]);
    await press(page, "main button", lang === "ar" ? "نشر المنتج" : "Publish product");
    await at(page, "V060", lang);
    await card("V060", [name, "86.00"]);
    expect(!errors.length, errors[0]);
    await context.close();
  }
};
checks["three quick presses on a card's plus add one, a later one adds another"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context } = await open("W031", lang, { width });
    await page.evaluate(() => window.SouqakDemo.save({ basket: [] }));
    const plus = page.locator(".card .add").filter({ visible: true }).first();
    await plus.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    const box = await plus.boundingBox();
    const hit = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const count = () => page.evaluate(() => window.SouqakDemo.read().basket.reduce((sum, item) => sum + item.qty, 0));
    for (let i = 0; i < 3; i++) { await hit(); if (i < 2) await page.waitForTimeout(270); }
    const first = await count();
    await page.waitForTimeout(800);
    await hit();
    expect(first === 1 && (await count()) === 2, `${lang} ${width}: ${first}, then ${await count()}`);
    await context.close();
  }
};
/* The first tap opens W029. The second one may reach the old page, or the new one before it is ready: it takes the heart off all the
   same. The browser may also drop a tap between two pages; then the heart stays on. */
checks["a second quick tap on the heart counts, whichever page it meets"] = async () => {
  const setup = () => addEventListener("click", (event) => { if (event.isTrusted) sessionStorage.setItem("taps", Number(sessionStorage.getItem("taps")) + 1); }, true);
  for (const [lang, width] of VIEWS) for (const gap of [0, 20, 60, 150]) {
    const { page, context } = await open("W022", lang, { width, setup });
    await page.locator("#save").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.evaluate(() => sessionStorage.removeItem("taps"));
    const box = await page.locator("#save").boundingBox();
    const hit = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const first = hit();
    await page.waitForTimeout(gap);
    await Promise.all([first, hit()]);
    await at(page, "W029", lang);
    await page.waitForTimeout(300);
    const now = await page.evaluate(() => ({ taps: Number(sessionStorage.getItem("taps")), on: document.querySelector("#save").getAttribute("aria-pressed") === "true", kept: (window.SouqakDemo.read().wish || []).length }));
    const wanted = now.taps % 2 === 1;
    expect(now.on === wanted && now.kept === Number(wanted), `${lang} ${width}, ${gap} ms: ${JSON.stringify(now)}`);
    await context.close();
  }
};
checks["a basket that was emptied stays empty after Back"] = async () => {
  for (const [lang, width] of VIEWS) {
    const { page, context } = await open("W001", lang, { width });
    await page.evaluate(() => { window.SouqakDemo.save({ basket: [{ id: "macbook", qty: 1, name: { ar: "ماك بوك", en: "MacBook" }, price: 849.99 }] }); window.SouqakDemo.go("W036"); });
    await at(page, "W036", lang);
    await page.waitForTimeout(500);
    await page.locator('button.step[data-label="less"]').filter({ visible: true }).first().click();
    await at(page, "W038", lang);
    await page.waitForTimeout(700);
    await page.locator("#confirm").click();
    await at(page, "W037", lang);
    await page.waitForTimeout(400);
    for (const time of [1, 2]) {
      await page.goBack();
      await page.waitForTimeout(1200);
      const shown = await page.locator(".store li.product").filter({ visible: true }).count();
      expect(!shown, `${lang} ${width}: Back ${time} shows ${shown} products`);
    }
    await context.close();
  }
};
checks["the chosen photo of a product stays on its other pages"] = async () => {
  const key = (page, on) => page.evaluate((box) => document.querySelector(box)?.dataset.artKey?.split("@")[0], on);
  for (const [lang, width] of VIEWS) {
    const { page, context } = await open("W022", lang, { width });
    await page.waitForFunction(() => document.querySelectorAll(".strip .thumb .ph[data-art-key]").length > 2);
    await page.locator(".thumb").filter({ visible: true }).nth(2).click();
    await page.waitForTimeout(400);
    const chosen = await key(page, ".gallery .main-photo, .gallery .photo");
    for (const [frame, on] of [["W023", ".gallery .main-photo, .gallery .photo"], ["W027", "#viewer-photo"]]) {
      await page.evaluate((to) => window.SouqakDemo.go(to), frame);
      await at(page, frame, lang);
      await page.waitForTimeout(1000);
      expect(chosen && (await key(page, on)) === chosen, `${lang} ${width} ${frame}: ${await key(page, on)} instead of ${chosen}`);
    }
    await context.close();
  }
};
/* The way in, from the demo's own address, as a visitor goes. SHOTS=<folder> keeps a picture of each stop. */
const KINDS = { customer: "W001", merchant: "V010", supplier: "S001", factory: "F001", investor: "I001" };
const visitor = async (lang, width, work) => {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 1024 } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const go = {
    page,
    at: async (frame) => {
      await page.waitForFunction((to) => window.SouqakDemo?.ready && window.SouqakDemo.frame === to, frame)
        .catch(async () => { throw Error(`${lang} ${width}: on ${(await state(page).catch(() => ({}))).frame} instead of ${frame}`); });
      expect((await state(page)).lang === lang, `${lang} ${width} ${frame}: other language`);
    },
    /* A pause, so that no press counts as the second one of a double press. */
    press: async (on, options) => { await page.waitForTimeout(650); await page.locator(on, options).filter({ visible: true }).first().click(); },
    shot: async (name) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: join(process.env.SHOTS, `${name}-${lang}-${width}.png`) }); } },
    home: async () => { await page.goto(`${origin}/demo-app/${lang === "ar" ? "index" : "en"}.html`); await go.at("W001"); },
    signOut: () => page.evaluate(() => window.SouqakDemo.save({ signedIn: false })),
    signIn: async (address, stop) => {
      await go.press(".demo-sign-in");
      await go.at("W011");
      await page.fill("#email", address);
      await page.fill("#password", "sample-only");
      await go.press("#submit");
      if (stop) await go.shot(stop);
    },
  };
  try { await work(go); expect(!errors.length, `${lang} ${width}: ${errors[0]}`); } finally { await context.close(); }
};
const everywhere = (work) => async () => { await Promise.all(VIEWS.map(([lang, width]) => visitor(lang, width, (go) => work(go, lang, width)))); };
checks["the demo opens on the home page with a way in, and the guide leads to the list of starts"] = everywhere(async (go, lang, width) => {
  await go.home();
  await go.shot("home");
  for (const on of [".demo-sign-in", ".demo-join"]) expect(await go.page.locator(on).isVisible(), `${lang} ${width}: no ${on}`);
  expect(!(await go.page.locator("#profile-button").isVisible()), `${lang} ${width}: a visitor has a picture`);
  expect(await go.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} ${width}: wider than the screen`);
  await go.press("#souqak-demo-guide > button");
  await go.shot("guide");
  await Promise.all([go.page.waitForURL(`**/demo-app/start-${lang}.html`), go.press("#souqak-demo-guide dialog > a")]);
  await go.shot("starts");
  await Promise.all([go.page.waitForURL("**/w001/**"), go.press("a.home")]);
});
/* One check for each kind, so that they can run side by side. */
for (const [kind, end] of Object.entries(KINDS)) checks[`a new ${kind} registers from the home page, lands on ${end} and signs in there again`] = everywhere(async (go, lang, width) => {
  await go.home();
  await go.press(".demo-join");
  await go.at("W016");
  await go.page.fill("#email", `${kind}@example.com`);
  await go.press("form button.primary");
  await go.at("V002");
  await go.press(`.kind:has(input[value=${kind}])`);
  await go.shot(`kind-${kind}`);
  await go.press("form button[type=submit]");
  if (kind === "merchant") {
    for (const step of ["V003", "V004", "V005", "V006", "V007", "V008"]) { await go.at(step); await go.press("form button[type=submit]"); }
    await go.at("V009");
    await go.press("a.button.primary");
    await go.at("V017");
    await go.press("button.choice.k1");
  }
  if (kind === "customer") {
    await go.at("W018");
    for (const [id, value] of Object.entries({ name: "Sample Shopper", phone: "000", year: "2000", month: "01", day: "01", password: "sample-only" })) await go.page.fill(`#${id}`, value);
    await go.page.selectOption("#country", "sa");
    await go.press("form button.primary");
    await go.at("W019");
    await go.page.fill("#postcode", "00000");
    await go.page.selectOption("#city", { index: 1 });
    await go.page.fill("#address", "Sample street");
    await go.press("form button.primary");
    await go.at("W020");
    await go.press("form button.primary");
    await go.at("W021");
    await go.press(".finish button");
  }
  await go.at(end);
  const undrawn = await go.page.locator("#demo-undrawn").count();
  expect(undrawn === (["supplier", "factory", "investor"].includes(kind) ? 1 : 0), `${lang} ${width} ${kind}: ${undrawn} lines about missing steps`);
  await go.shot(`landed-${kind}`);
  await go.home();
  expect(await go.page.locator("#profile-button").isVisible() && !(await go.page.locator(".demo-join").isVisible()), `${lang} ${width} ${kind}: not signed in on the home page`);
  await go.press("#profile-button");
  await go.at("W002");
  expect(await go.page.locator(".demo-dashboard").count() === (kind === "customer" ? 0 : 1), `${lang} ${width} ${kind}: way to the dashboard`);
  if (kind === "merchant") await go.shot("menu");
  if (kind !== "customer") { await go.press(".demo-dashboard"); await go.at(end); expect(!(await go.page.locator("#demo-undrawn").count()), `${kind}: the line shows twice`); await go.home(); await go.press("#profile-button"); await go.at("W002"); }
  /* Out, and in again with the same address: the account knows its kind. */
  await go.press("#account-panel .choice:not(.demo-dashboard)", { hasText: /Sign out|تسجيل الخروج/ });
  await go.at("W004");
  await go.press("#confirm-yes");
  await go.at("W011");
  await go.home();
  await go.signIn(`${kind}@example.com`);
  await go.at(end);
});
checks["a sign-in with another address asks whose account it is and opens that page"] = everywhere(async (go) => {
  for (const [at, end] of Object.values(KINDS).entries()) {
    await go.home();
    await go.signIn("someone@example.com", at ? "" : "which");
    await go.press(`dialog.demo-panel button:nth-of-type(${at + 1})`);
    await go.at(end);
    await go.signOut();
  }
  /* The mark leads out of the sign-in page, and the page's own link to a new account. */
  await go.home();
  await go.press(".demo-sign-in");
  await go.at("W011");
  await go.press(".app-mark .art");
  await go.at("W001");
  await go.press(".stores-buttons .solid");
  await go.at("W016");
});
/* The own picture in the header of a supplier, factory and investor: their own pages, never the vendor's V017. */
const PICTURE = "#souqak-account, .vf-actions .vf-action:last-child";
const OWN_PAGES = { S001: ["S008", "S012", "W011"], S014: ["S001", "S008", "S012", "W011"], F001: ["F002", "W011"], F002: ["F001", "W011"], I001: ["I006", "W011"], I005: ["I001", "I006", "W011"] };
checks["the own picture of a supplier, factory and investor opens their own list, and a vendor's still opens V017"] = everywhere(async (go, lang, width) => {
  const jump = async (frame) => { await go.page.evaluate((to) => window.SouqakDemo.go(to), frame); await go.at(frame); };
  await go.home();
  for (const [frame, ends] of Object.entries(OWN_PAGES)) {
    for (const [index, end] of ends.entries()) {
      await go.page.evaluate(() => sessionStorage.clear());
      await jump(frame);
      await go.press(PICTURE);
      const panel = go.page.locator("#souqak-panel[open]");
      await panel.waitFor();
      if (!index) await go.shot(`own-picture-${frame}`);
      expect(/not designed yet|لم تُصمَّم بعد/.test(await panel.innerText()), `${lang} ${width} ${frame}: the list does not say that the page is missing`);
      /* The first button is Close. */
      expect(await panel.locator("button").count() === ends.length + 1, `${lang} ${width} ${frame}: ${await panel.locator("button").count() - 1} entries`);
      await panel.locator("button").nth(index + 1).click();
      await go.at(end);
      if (end === "W011") expect(await go.page.evaluate(() => window.SouqakDemo.read().signedIn === false), `${lang} ${width} ${frame}: still signed in`);
    }
  }
  /* The vendor's menu borrows S014. */
  await jump("V010");
  await jump("S014");
  await go.press(PICTURE);
  await go.at("V017");
});
checks["the steps of a new account count to one number, for a shopper to 4 and for a merchant to 7"] = everywhere(async (go, lang, width) => {
  const jump = async (frame) => { await go.page.evaluate((to) => window.SouqakDemo.go(to), frame); await go.at(frame); };
  const count = async (step, all) => {
    const [text, line] = await go.page.evaluate(() => {
      const bar = document.querySelector(".progress"), done = bar.querySelector("span");
      return [document.querySelector(".step-pill").textContent.replace(/\s+/g, " ").trim(), done.getBoundingClientRect().width / bar.getBoundingClientRect().width];
    });
    expect(text === (lang === "ar" ? `الخطوة ${step} من ${all}` : `Step ${step} of ${all}`), `${lang} ${width}: "${text}" instead of ${step} of ${all}`);
    expect(Math.abs(line - step / all) < 0.01, `${lang} ${width}: the line shows ${line} at ${step} of ${all}`);
  };
  const choose = (kind) => go.press(`.kind:has(input[value=${kind}])`);
  await go.home();
  await jump("V002");
  await count(1, 7);
  await choose("customer");
  await count(1, 4);
  await go.shot("steps-customer");
  await choose("merchant");
  await count(1, 7);
  await go.press("form button[type=submit]");
  await go.at("V003");
  await count(2, 7);
  await go.page.goBack();
  await go.at("V002");
  await choose("customer");
  await go.press("form button[type=submit]");
  await go.at("W018");
  await count(2, 4);
  await go.page.goBack();
  await go.at("V002");
  /* The browser may open the page anew, with the drawn card chosen; the count always belongs to the chosen card. */
  await count(1, await go.page.evaluate(() => document.querySelector("input[name=account]:checked").value) === "customer" ? 4 : 7);
});
// --part=1/3 runs every third check, so that parts can run side by side. --only=message runs the checks with that word in their name.
const flag = (name, fallback) => process.argv.find((item) => item.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const [part, parts] = flag("part", "1/1").split("/").map(Number);
const mine = Object.entries(checks).filter(([name]) => name.includes(flag("only", ""))).filter((_, index) => index % parts === part - 1);
if (!mine.length) throw Error("No check has that name");
for (const [name, check] of mine) {
  try {
    await check();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name} | ${error.message.split("\n")[0]}`);
  }
}
await browser.close();
server.close();
console.log(`${mine.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
