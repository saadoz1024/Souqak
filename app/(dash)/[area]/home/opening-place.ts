/** Where a row stood when it was opened. It is kept in the history entry of its own list, so that the browser's Back finds
 * the place of exactly that opening. `top` is the scroll, `offset` the row's distance from the top of the window. */
export type OpeningPlace = { id: string; top: number; offset: number; width: number; height: number;
  /** Set only while a page from the browser's cache loads itself again, which the browser calls a reload. */
  returning?: true };

/** The place stored for this row, or null when there is none or it is not whole. */
export function placeIn(state: unknown, id: string): OpeningPlace | null {
  const place = (state as { souqakPlace?: Partial<OpeningPlace> | null } | null | undefined)?.souqakPlace;
  if (!place || place.id !== id) return null;
  const whole = [place.top, place.offset, place.width, place.height].every(Number.isFinite) && place.top! >= 0;
  return whole ? place as OpeningPlace : null;
}

/** The scroll that brings the row back. `row.top` is measured from the top of the page, `row.window` is the window's height.
 * UNCHANGED means the same window and the row at the same height of the page, within 1 px. Then it is exactly the old
 * scroll, also for a row that was cut off. Only otherwise the row gets its old distance from the top of the window, and
 * is moved just into the window if it would be cut off there. */
export function scrollFor(place: OpeningPlace, row: { top: number; height: number; width: number; window: number }) {
  const unchanged = row.width === place.width && row.window === place.height && Math.abs(row.top - place.top - place.offset) <= 1;
  if (unchanged) return place.top;
  const lowest = row.top, highest = row.top + row.height - row.window;
  return Math.max(0, Math.min(lowest, Math.max(highest, row.top - place.offset)));
}

/** Writes the row's id into the address and its place beside whatever the history entry holds already. */
export function keepOpeningPlace(row: HTMLElement) {
  const place: OpeningPlace = { id: row.id, top: window.scrollY, offset: row.getBoundingClientRect().top, width: innerWidth, height: innerHeight };
  // Without its own mark, Next.js takes the new address over and puts its two values back by itself.
  history.replaceState({ ...history.state, __NA: undefined, souqakPlace: place }, "", "#" + row.id);
}

const openedRow = () => location.hash.slice(1);
const markReturning = (place: OpeningPlace, returning?: true) =>
  history.replaceState({ ...history.state, souqakPlace: { ...place, returning } }, "");

/** Before a page from the browser's cache loads itself again: that load is still a return. */
export function keepReturning() {
  const place = placeIn(history.state, openedRow());
  if (place) markReturning(place, true);
}

/** The place to go back to, when the browser's Back or Forward brought this page. Never on a normal load or a reload. */
export function returningOpeningPlace() {
  const place = placeIn(history.state, openedRow());
  if (!place) return null;
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return place.returning || load?.type === "back_forward" ? place : null;
}

export function returnPlace() {
  const place = returningOpeningPlace();
  if (place?.returning) markReturning(place);
  return place;
}

/** Without the row, the old scroll as far as the page allows. */
export function scrollToPlace(place: OpeningPlace, row: HTMLElement | null) {
  const box = row?.getBoundingClientRect();
  const top = box ? scrollFor(place, { top: box.top + window.scrollY, height: box.height, width: innerWidth, window: innerHeight }) : place.top;
  window.scrollTo({ top, behavior: "instant" });
}
