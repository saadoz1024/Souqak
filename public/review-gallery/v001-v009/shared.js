/* What the registration frames add to the shared shell. Frames are collected here; start.js shows them. */
(() => {
  "use strict";
  const { t, lang, svg } = Auth;
  const pages = {};
  Auth.frame = (code, page) => { pages[code] = page; };
  const arrowRight = svg(16, '<path d="M5 12h14m-7-7 7 7-7 7"/>');
  const arrowLeft = svg(16, '<path d="M19 12H5m7 7-7-7 7-7"/>');
  /* Arabic keeps the arrows where the design draws them; English reads "Next ->" and "<- Back". */
  const forward = (text) => (lang === "en" ? `${text}${arrowRight}` : `${arrowRight}${text}`);
  const backward = (text) => (lang === "en" ? `${arrowLeft}${text}` : `${text}${arrowLeft}`);
  /* Back and Next side by side: the order in the page is the order on the screen. */
  const steps = (previous, text) => {
    const back = `<a class="button soft auto" href="?frame=${previous}&amp;lang=${lang}">${backward(t("رجوع", "Back"))}</a>`;
    const next = Auth.button(text);
    return `<div class="steps">${lang === "en" ? back + next : next + back}</div>`;
  };
  window.Reg = { pages, forward, backward, steps };
})();
