/* The controls that the full header brought to F001, W047 and W048, which had none of them before (see chrome.mjs).
   Every other entry of the header and menu keeps the rule of its own area. */
(() => {
  "use strict";
  const demo = window.SouqakDemo;
  const orders = ["W047", "W048"];
  const basket = () => (demo.read().basket?.length ? "W036" : "W008");
  /* The bell opens the page's own list of notices. */
  const notices = () => {
    document.querySelector("[aria-labelledby='notice-title'] .panel-heading button").click();
    return false;
  };
  demo.routes({
    rules: [
      { from: "F001", on: ".vf-category", to: "W003" },
      { from: "F001", on: ".vf-actions .vf-action:first-child", to: "W036" },
      { from: "F001", on: ".vf-actions .vf-action:nth-child(2)", run: notices, see: "#souqak-panel[open]" },
      { from: orders, on: ".store-header .category", to: "W003", widths: [0, 699] },
      { from: orders, on: '.store-header [data-label="cart"]', to: basket },
      { from: orders, on: ".store-header #bell-button", to: "W009" },
      { from: orders, on: ".store-header #profile-button", to: () => (demo.read().signedIn === false ? "W011" : "W002") },
    ],
  });
})();
