// A second press never answers a question that nobody has read, and never reaches what comes in the place of something else.
// One rule for everything that changes its meaning under the finger (a question opens or closes, a button becomes another
// one, a box arrives, rows move): a press counts only if it began after the change was on the screen, and at least `pause`
// after the START of the press before it, wherever that one was. The times are the browser's own times of the presses, so a
// slow page that hands them over late changes nothing.
// Where things only move, that is a rule for the pointer, and only for what moved: a key stays with its own button. There the
// press before counts only at the same place: a double click does not travel, and a press somewhere else was aimed. Quick
// presses that began before the move stay with the button they began on until there is a pause, however many they are. Those
// that began before a change reach nothing until then, not even their own button: it may mean something else now.
// Every question of the shop and the vendor's list opens here.

/** Longer than the slowest double click that is usual (0.5 s). */
export const pause = 800;

/** When the finger, the mouse button or the key went down, and the press before it. A key that is held stays one press. `since`: when the
 * quick presses began that it belongs to. After a pause that is the press itself. */
export type Press = { began: number; before: number; since: number };

const alone = ({ began, before }: Press) => began - before >= pause;

/** Whether a press may click, `painted` being when the newest change was on the screen. Quick presses are fine later, but only those that
 * began after it. The ones from before it were never aimed at what is there now, however long they go on. */
export const reaches = (painted: number, press: Press) => press.since >= painted && (press.began >= painted + pause || alone(press));

export type Click = {
  /** The browser's own count of quick clicks. 0: no mouse and no finger made it, but a key or an aid. */
  count: number;
  /** "mouse", "touch" or "pen", and empty for a key or an aid. */
  by: string;
  at: number;
};

/** Whether a click answers a question that was shown at `shown`. `key`: the key that is down now. */
export function answers(shown: number, { count, by, at }: Click, pointer: Press | null, key: Press | null): boolean {
  // A click of a mouse or a finger always needs its own press. The browser's count is only an extra: for a finger it stays 1.
  if (count > 0 || by) return count < 2 && !!pointer && pointer.began >= shown + pause && alone(pointer);
  // The safe answer has the keyboard's place first, so a key needs no time to read.
  if (key) return key.began >= shown && alone(key);
  // An aid such as a screen reader or voice control clicks without any press. No press from before speaks against it.
  return at >= shown + pause;
}

/** `key` is only set while Enter or Space is down, because only then a click comes from it. */
let pointer: Press | null = null, key: Press | null = null, name = "", last = -Infinity;
/** When the newest quick presses began. A key goes on with those of the mouse too. */
let run = -Infinity;
/** When the newest change was on the screen. Until then nothing counts. */
let painted = -Infinity, turn = 0;
/** The same for what moved: its buttons lie somewhere else now. `first`: the first thing on the page that did. */
let settled = -Infinity, move = 0, first: Element | null = null;
/** A finger does not hit the same point twice. */
const near = 40;
/** The quick presses at one place: where the newest one was, the button they belong to, and when that was last pressed. */
let spot = { x: -Infinity, y: 0, on: null as Element | null, began: -Infinity };
/** Until when no pointer counts. */
let held = 0;
/** Where something lay that left by itself, and until when a press there is meant for it. */
let empty: { place: DOMRect; until: number }[] = [];
const meant = (x: number, y: number) => Math.max(...empty.filter(({ place }) => x >= place.left && x <= place.right && y >= place.top && y <= place.bottom).map(({ until }) => until));

const made = (event: MouseEvent): Click => ({ count: event.detail, by: (event as PointerEvent).pointerType ?? "", at: performance.now() });
const swallow = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
/** Space writes there, and presses nothing. */
const writing = (at: EventTarget | null) => at instanceof HTMLElement && (at.isContentEditable || at.matches("textarea, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset])"));

if (typeof document !== "undefined") {
  const press = (began: number): Press => { const before = last; last = began; if (began - before >= pause) run = began; return { began, before, since: run }; };
  addEventListener("pointerdown", event => {
    pointer = press(event.timeStamp);
    // Where something has just left, what lies there now is not the button of this press.
    const { x, y } = event, on = pointer.began < meant(x, y) ? null : (event.target as Element).closest("button, a, label");
    // Twice the same button means the same.
    const repeats = !alone(pointer) && Math.hypot(x - spot.x, y - spot.y) < near && !(on && on === spot.on);
    spot = repeats ? { ...spot, x, y } : { x, y, on, began: pointer.began };
    pointer.since = run = spot.began;
  }, true);
  addEventListener("keydown", event => {
    // Only these two press a button. After any other key, such as Tab, the next one is aimed.
    if (event.key !== "Enter" && (event.key !== " " || writing(event.target))) { run = event.timeStamp; return; }
    // Held since before this page or window had the keyboard: it never began here.
    if (event.repeat) { key ??= { began: -Infinity, before: -Infinity, since: -Infinity }; name = event.key; return; }
    [key, name] = [press(event.timeStamp), event.key];
  }, true);
  addEventListener("keyup", event => {
    if (event.key !== name) return;
    // Space clicks when it is let go, right after this.
    const mine = key;
    if (name === "Enter") key = null; else setTimeout(() => { if (key === mine) key = null; });
  }, true);
  addEventListener("blur", event => { if (event.target === window) key = null; }, true);
  addEventListener("click", event => {
    const { count, by } = made(event), pointed = count > 0 || !!by, press = pointed ? pointer : key;
    const shifted = pointed && (!first?.isConnected || first.contains(event.target as Node) || !!(first.compareDocumentPosition(event.target as Node) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (press && (!reaches(painted, press) || shifted && press.since < settled || pointed && (press.began < held || press.since < meant(spot.x, spot.y)))) swallow(event);
  }, true);
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** An extra: no pointer gets through for a moment. `html[data-hold]` in base.css. A shorter pause never ends one that is running. */
export function hold(time = pause) {
  const until = performance.now() + time;
  if (time <= 0 || until <= held) return;
  held = until;
  document.documentElement.dataset.hold = "";
  clearTimeout(timer);
  timer = setTimeout(() => { delete document.documentElement.dataset.hold; }, time);
}

const drawn = (then: (at: number) => void) => requestAnimationFrame(() => requestAnimationFrame(() => then(performance.now())));

/** Something on the page means something else now. No pointer at all gets through for the first moment. */
export function changed(then?: (at: number) => void) {
  painted = Infinity;
  spot.on = null;
  hold();
  const mine = ++turn;
  drawn(now => {
    // A newer change is not on the screen yet.
    if (mine === turn) painted = now;
    hold();
    then?.(now);
  });
}

/** Rows moved, or a box pushed the page down: another button may lie under the pointer. `from`: the first thing that moved. What
 * comes before it stayed where it was. Without it the whole page moved, and so it does when something else moved a moment ago. */
export function moved(from: Element | null = null) {
  first = performance.now() < settled + pause && first !== from ? null : from;
  settled = Infinity;
  const mine = ++move;
  drawn(now => { if (mine === move) settled = now; });
}

/** Something that lies over the page is about to leave without a press on it, and somebody may be reaching for it. For the first moment no
 * pointer gets through at its place. Everywhere else the page goes on, and a key stays with its own button. */
export function leaves(what: Element) {
  const mine = { place: what.getBoundingClientRect(), until: Infinity };
  empty = [...empty.slice(-3), mine];
  drawn(now => { mine.until = now + pause; });
}

/** Guards the buttons of a question that is open now, until the answer of this function is called. */
export function guard(question: HTMLElement): () => void {
  // Until it is painted nobody can have read it.
  let shown = Infinity;
  const check = (event: MouseEvent) => {
    // Typing, choosing and marking words in a form are not answers.
    if (!(event.target as Element).closest("button")) return;
    // It may close now, and the next press must not reach what lies below.
    if (answers(shown, made(event), pointer, key)) changed(); else swallow(event);
  };
  question.addEventListener("click", check, true);
  changed(at => { shown = at; });
  return () => { question.removeEventListener("click", check, true); changed(); };
}

/** `data-safe`: the button that loses nothing. It gets the keyboard's place, because React's `autoFocus` is not in a page that the
 * browser draws by itself, and the first button would get it. */
export function openQuestion(dialog: HTMLDialogElement) {
  open(dialog, guard(dialog));
}

/** A form to fill in. Only its first moment is guarded, by the rule for every change: later a quick press on "Save" or a switch counts,
 * because a button that does nothing and says nothing looks as if it had saved. The form itself must not send twice, and a button in it that
 * loses something opens a question of its own. */
export function openForm(dialog: HTMLDialogElement) {
  changed();
  open(dialog, () => changed());
}

function open(dialog: HTMLDialogElement, end: () => void) {
  dialog.addEventListener("cancel", () => changed(), { once: true });
  dialog.addEventListener("close", end, { once: true });
  dialog.showModal();
  dialog.querySelector<HTMLElement>("[data-safe]")?.focus();
}
