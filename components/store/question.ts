// A question before something is lost. The second press of a double click must not answer it before anybody has read it,
// and must not reach what lies under it when it closes.
// The same holds where one button takes the place of another. `html[data-hold]` in base.css lets no pointer through meanwhile.
// The keyboard needs no such pause: the safe answer has its place when the question opens.
// Longer than the slowest double click that is usual (0.5 s).
export const pause = 800;
let timer: ReturnType<typeof setTimeout> | undefined;
let end = 0;

/** A shorter pause never ends one that is running: only the later end counts. */
export function hold(time = pause) {
  const until = performance.now() + time;
  if (time <= 0 || until <= end) return;
  end = until;
  document.documentElement.dataset.hold = "";
  clearTimeout(timer);
  timer = setTimeout(() => { delete document.documentElement.dataset.hold; }, time);
}

export function openQuestion(dialog: HTMLDialogElement) {
  hold();
  dialog.addEventListener("close", () => hold(), { once: true });
  dialog.showModal();
}
