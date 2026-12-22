// A dialog or drawer over the page: focus moves in and stays in, Escape and [data-close] close it,
// focus goes back to the opener, and the page behind cannot be reached meanwhile.
"use strict";
const Overlay = (() => {
  let shell, opener, scroll;
  const behind = () => [...document.body.children].filter((e) => e !== shell && e.tagName !== "SCRIPT");
  function close() {
    if (!shell) return;
    behind().forEach((e) => (e.inert = false));
    shell.remove();
    shell = null;
    document.body.classList.remove("k-open");
    scrollTo(0, scroll);
    opener?.focus({ preventScroll: true });
  }
  // open(html, { cls, from }): html holds one element with role="dialog".
  function open(html, { cls = "", from = document.activeElement } = {}) {
    close();
    opener = from;
    scroll = scrollY;
    shell = document.createElement("div");
    shell.className = `k-overlay ${cls}`;
    shell.innerHTML = html;
    document.body.append(shell);
    document.body.classList.add("k-open");
    behind().forEach((e) => (e.inert = true));
    scrollTo(0, 0);
    const dialog = shell.querySelector("[role=dialog]");
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
    shell.addEventListener("click", (event) => (event.target === shell || event.target.closest("[data-close]")) && close());
    shell.addEventListener("keydown", (event) => {
      if (event.key === "Escape") return close();
      if (event.key !== "Tab") return;
      const stops = [...dialog.querySelectorAll("a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)")];
      const at = stops.indexOf(document.activeElement);
      const last = event.shiftKey ? at <= 0 : at === stops.length - 1;
      if (!last) return;
      event.preventDefault();
      stops.at(event.shiftKey ? -1 : 0)?.focus();
    });
    return dialog;
  }
  return { open, close };
})();
