// A question before something is lost. The second press of a double click must not answer it before anybody has read it,
// and must not reach what lies under it when it closes. `html[data-hold]` in base.css lets no pointer through meanwhile.
// The keyboard needs no such pause: the safe answer has its place when the question opens.
const pause = 600;
let timer: ReturnType<typeof setTimeout> | undefined;

function hold() {
  document.documentElement.dataset.hold = "";
  clearTimeout(timer);
  timer = setTimeout(() => { delete document.documentElement.dataset.hold; }, pause);
}

export function openQuestion(dialog: HTMLDialogElement) {
  hold();
  dialog.addEventListener("close", hold, { once: true });
  dialog.showModal();
}
