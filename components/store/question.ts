// A question before something is lost. Its buttons count a press only if that press BEGAN after this very question was
// shown, and is not the second or later one of a double click, a double tap or a key that is pressed again or held.
// Each opened question knows by itself when it was shown, so no other pause, answer or question can shorten that.
// Every question of the shop and the vendor's list opens here.

/** Longer than the slowest double click that is usual (0.5 s). */
export const pause = 800;
/** A press of the same key or near the same place within this time belongs to the one before it. */
const again = 500, near = 40;

export type Press = {
  /** When the finger, the mouse button or the key went down. A key that is held stays one press. */
  began: number;
  key: string | null; x: number; y: number;
  /** When the key was let go. Null while it is held, and for a pointer. */
  end: number | null;
  /** It is the second or later one of several quick ones. */
  repeated: boolean;
  /** It has clicked something already. */
  spent: boolean;
};

export function pressed(before: Press | null, now: Pick<Press, "began" | "key" | "x" | "y">): Press {
  const repeated = !!before && now.began - before.began < again && now.key === before.key
    && (now.key !== null || Math.hypot(now.x - before.x, now.y - before.y) < near);
  return { ...now, end: null, repeated, spent: false };
}

export type Click = {
  /** The browser's own count of quick clicks. 0: no mouse and no finger made it, but a key or an aid. */
  count: number;
  /** "mouse", "touch" or "pen", and empty for a key or an aid. */
  by: string;
  at: number;
};

/** Whether a click answers a question that was shown at `shown`. `pointer` and `key`: the newest press of each kind. */
export function answers(shown: number, { count, by, at }: Click, pointer: Press | null, key: Press | null): boolean {
  const real = (press: Press, from: number) => !press.repeated && !press.spent && press.began >= from;
  // A click of a mouse or a finger always needs its own press, however late a slow page hands it over.
  if (count > 0 || by) return count < 2 && !!pointer && real(pointer, shown + pause);
  // Enter clicks while it is down, Space when it is let go. The safe answer has the keyboard's place first, so no pause.
  if (key && (key.end === null || at - key.end < 1000)) return real(key, shown);
  // An aid such as a screen reader or voice control clicks without any press.
  return at >= shown + pause;
}

let pointer: Press | null = null, key: Press | null = null;
/** Until when no press counts. */
let held = 0;
if (typeof document !== "undefined") {
  addEventListener("pointerdown", ({ timeStamp, clientX, clientY }) => { pointer = pressed(pointer, { began: timeStamp, key: null, x: clientX, y: clientY }); }, true);
  // What began before the end of a pause reaches nothing, also when a slow page hands it over after that.
  addEventListener("click", event => {
    if (event.detail > 0 && pointer && pointer.began < held) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  // Only these two keys press a button.
  addEventListener("keydown", event => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) key = pressed(key, { began: event.timeStamp, key: event.key, x: 0, y: 0 }); }, true);
  addEventListener("keyup", event => { if (key && key.key === event.key) key.end ??= performance.now(); }, true);
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** An extra: no pointer gets through for a moment, so that a second press does not reach what comes in the place of a
 * button. `html[data-hold]` in base.css. A shorter pause never ends one that is running. */
export function hold(time = pause) {
  const until = performance.now() + time;
  if (time <= 0 || until <= held) return;
  held = until;
  document.documentElement.dataset.hold = "";
  clearTimeout(timer);
  timer = setTimeout(() => { delete document.documentElement.dataset.hold; }, time);
}

/** `data-safe`: the button that loses nothing. It gets the keyboard's place, because React's `autoFocus` is not in a page that the
 * browser draws by itself, and the first button would get it. */
export function openQuestion(dialog: HTMLDialogElement) {
  // Until it is painted nobody can have read it.
  let shown = Infinity;
  const guard = (event: MouseEvent) => {
    // Typing, choosing and marking words in a form are not answers.
    if (!(event.target as Element).closest("button")) return;
    const click = { count: event.detail, by: (event as PointerEvent).pointerType ?? "", at: performance.now() };
    if (answers(shown, click, pointer, key)) {
      const press = click.count > 0 || click.by ? pointer : key;
      if (press) press.spent = true;
      // It may close now, and the next press must not reach what lies below.
      hold();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  dialog.addEventListener("click", guard, true);
  dialog.addEventListener("cancel", () => hold(), { once: true });
  dialog.addEventListener("close", () => { dialog.removeEventListener("click", guard, true); hold(); }, { once: true });
  hold();
  dialog.showModal();
  dialog.querySelector<HTMLElement>("[data-safe]")?.focus();
  requestAnimationFrame(() => requestAnimationFrame(() => { shown = performance.now(); hold(); }));
}
