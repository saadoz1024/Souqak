/* Loaded before the page is drawn. flow.js comes later, and until then nobody would hear a second quick tap that lands on
   the page the first one opened (45 to 110 ms after it). The tap is kept here, and flow.js gives it to the heart, plus or
   arrow that stands there once the page is ready. It never reaches the unfinished page. */
(() => {
  "use strict";
  const read = (key) => {
    try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
  };
  const early = window.SOUQAK_DEMO_EARLY = {
    KEY: "souqak-demo-owed",
    owe(x, y) {
      try { sessionStorage.setItem(early.KEY, JSON.stringify([...(read(early.KEY) ?? []), { at: Date.now(), x, y }])); } catch { /* nothing kept */ }
    },
    /* Every kept tap once. An old one belongs to a page that never opened. */
    take() {
      const taps = read(early.KEY) ?? [];
      try { sessionStorage.removeItem(early.KEY); } catch { /* nothing kept */ }
      return taps.filter((tap) => Date.now() - tap.at < 5000);
    },
    stop: () => removeEventListener("click", listen, true),
  };
  const listen = (event) => {
    if (!event.isTrusted || !event.detail || event.button > 0) return;
    const before = read("souqak-demo-press");
    if (!before?.quick || Date.now() - before.at >= 600 || Math.hypot(event.clientX - before.x, event.clientY - before.y) >= 30) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    early.owe(event.clientX, event.clientY);
  };
  addEventListener("click", listen, true);
})();
