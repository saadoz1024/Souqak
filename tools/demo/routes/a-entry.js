/* The one way in: "Sign in" and "Create account" in the website's header, the five kinds of account, and where each one lands.
   W011 signs in. W016 and V002 create an account. V001 and W017 are drawn twice of the same and stay in the list of screens. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const t = demo.t;
  const HOME = { customer: "W001", merchant: "V010", supplier: "S001", factory: "F001", investor: "I001" };
  const NAMES = {
    customer: ["المتسوق", "Shopper"], merchant: ["البائع", "Vendor"], supplier: ["المورد", "Supplier"],
    factory: ["المصنع", "Factory"], investor: ["المستثمر", "Investor"],
  };
  /* The design has no registration steps for these three. */
  const UNDRAWN = {
    supplier: ["خطوات تسجيل المورد لم تُصمَّم بعد، لذلك تفتح لوحة التحكم مباشرة.", "The registration steps for a supplier are not designed yet, so the dashboard opens at once."],
    factory: ["خطوات تسجيل المصنع لم تُصمَّم بعد، لذلك تفتح لوحة التحكم مباشرة.", "The registration steps for a factory are not designed yet, so the dashboard opens at once."],
    investor: ["خطوات تسجيل المستثمر لم تُصمَّم بعد، لذلك تفتح لوحة التحكم مباشرة.", "The registration steps for an investor are not designed yet, so the dashboard opens at once."],
  };
  const member = () => demo.read().signedIn === true;
  const kind = () => demo.read().kind ?? "customer";
  const mail = (text) => text.trim().toLowerCase();

  /* Signs a kind of account in and gives the frame it lands on. */
  const land = (chosen) => {
    demo.save({ signedIn: true, kind: chosen });
    return HOME[chosen];
  };
  /* A new account: the address given on W016 opens the same kind again at the next sign-in. */
  const join = (chosen) => {
    const { joining, accounts } = demo.read();
    if (joining) demo.save({ accounts: { ...accounts, [joining]: chosen }, joining: null });
    if (UNDRAWN[chosen]) demo.save({ undrawn: chosen });
    return land(chosen);
  };
  /* For walk.mjs: some frames open with a box or panel over the header; it works once the person has closed it. */
  const uncover = () => {
    for (const box of document.querySelectorAll("dialog[open]")) box.close();
    if (document.querySelector("#language-panel:not([hidden]), #account-panel:not([hidden]), #cart-panel:not([hidden]), #notice-panel:not([hidden])")) document.body.click();
  };
  const asMember = () => { demo.save({ signedIn: true }); paint(); };
  window.SouqakEntry = {
    NAMES, UNDRAWN, land, join, uncover, asMember,
    joining: (address) => demo.save({ joining: mail(address) }),
    known: (address) => demo.read().accounts?.[mail(address)],
  };

  /* ---------- The website's header: a visitor sees the way in where a signed-in person sees their picture ---------- */
  const paint = () => {
    const bar = document.querySelector(".store-header .main-bar");
    if (!bar?.querySelector(".account")) return;
    if (!bar.querySelector(".demo-entry")) {
      const box = document.createElement("div");
      box.className = "demo-entry";
      for (const [name, ar, en] of [["demo-sign-in", "تسجيل الدخول", "Sign in"], ["demo-join", "إنشاء حساب", "Create account"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = name;
        button.textContent = t(ar, en);
        box.append(button);
      }
      bar.append(box);
    }
    document.documentElement.toggleAttribute("data-demo-visitor", !member());
  };
  /* A page kept by the browser may be older than the last sign-in or sign-out. */
  addEventListener("pageshow", (event) => { if (event.persisted) paint(); });

  /* The account menu of W002 is the shopper's. Whoever has a dashboard also finds the way back to it there. */
  const dashboardEntry = () => {
    const first = document.querySelector("#account-panel .choices li");
    if (!first || kind() === "customer" || document.querySelector(".demo-dashboard")) return;
    const item = first.cloneNode(true);
    const link = item.querySelector(".choice");
    link.classList.add("demo-dashboard");
    link.querySelector("[data-copy]").removeAttribute("data-copy");
    link.lastElementChild.textContent = t("لوحة التحكم", "My dashboard");
    first.before(item);
  };

  /* Said once, on the dashboard that opened instead of the missing steps. */
  const sayUndrawn = () => {
    const { undrawn } = demo.read();
    if (!undrawn || demo.frame !== HOME[undrawn]) return;
    demo.save({ undrawn: null });
    const line = document.createElement("p");
    line.id = "demo-undrawn";
    line.setAttribute("role", "status");
    Object.assign(line.style, {
      position: "fixed", insetInline: "16px", bottom: "72px", margin: "0 auto", maxWidth: "460px", zIndex: "1100", pointerEvents: "none",
      padding: "12px 16px", borderRadius: "12px", background: "#1a144f", color: "#fff", textAlign: "center", font: "inherit", fontSize: "14px", lineHeight: "1.5",
    });
    line.textContent = t(...UNDRAWN[undrawn]);
    document.body.append(line);
    setTimeout(() => line.remove(), 10000);
  };

  /* Whoever stands on a dashboard or an account page is signed in, also when it was opened from the list of screens. */
  const AREAS = { Vendor: "merchant", Supplier: "supplier", Factory: "factory", Investor: "investor" };
  const ACCOUNT = ["W002", "W004", "W045", "W046", "W047", "W048", "W049", "W050"];
  const enter = {};
  for (const [frame, { area }] of Object.entries(demo.frames)) {
    const own = AREAS[area];
    if (own ? !/^V00\d$/.test(frame) : ACCOUNT.includes(frame)) {
      enter[frame] = () => {
        /* Dashboards share some screens, so only the first page of one says whose it is. */
        if (own && (HOME[own] === frame || !member() || !demo.read().kind)) land(own);
        else if (!member()) demo.save({ signedIn: true });
        paint();
        if (frame === "W002") dashboardEntry();
        sayUndrawn();
      };
    } else if (!own) enter[frame] = paint;
  }

  /* On a phone the search panel lies over these buttons until a press beside it closes it. */
  const beside = () => { if (document.querySelector("#search-panel:not([hidden])")) document.body.click(); };
  /* The box of W028 and the spinner of W043 cover the header and lead to another screen themselves. */
  const covered = ["W028", "W043"];
  const invited = () => !member() && !!document.querySelector(".demo-entry");
  demo.routes({
    rules: [
      { from: "*Website", not: covered, setup: [uncover, beside], on: ".demo-sign-in", to: "W011", when: invited },
      { from: "*Website", not: covered, setup: [uncover, beside], on: ".demo-join", to: "W016", when: invited },
      { from: "W002", on: ".demo-dashboard", setup: [() => { demo.save({ kind: "merchant" }); dashboardEntry(); }], to: () => HOME[kind()] },
      /* The mark on the sign-in card and in the header of the steps goes home, so nobody is stuck there. */
      { from: ["V001", "W011", "W012", "W016"], on: ".app-mark .art", to: "W001" },
      { from: ["W013", "W014", "W015", "W017", "W018", "W019", "W020", "W021"], on: ".step-header .art.brand", to: "W001" },
    ],
    enter,
  });
})();
