"use strict";

const dialog = document.querySelector("#success");
const opener = document.querySelector("#publish");
const closer = document.querySelector("#close");
let scrolled = 0;

function show() {
  scrolled = scrollY;
  dialog.showModal();
}

// This address shows the open dialog. The dialog itself takes the focus first,
// so the picture has no focus ring.
dialog.tabIndex = -1;
show();
dialog.focus({ preventScroll: true });

opener.addEventListener("click", () => {
  show();
  closer.focus({ preventScroll: true });
});
closer.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  scrollTo(0, scrolled);
  // Scrolls only when the button is out of view: the first dialog opens with the page, at its top.
  opener.focus();
});
// Close is the only enabled control, so Tab stays on it instead of leaving the
// page for the browser toolbar.
document.addEventListener("keydown", (event) => {
  if (!dialog.open || event.key !== "Tab") return;
  event.preventDefault();
  closer.focus();
});
