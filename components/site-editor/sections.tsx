"use client";
// The list of the page's sections: choose, move, copy and remove, with the mouse, a finger or the keyboard alone.
// It stands in the place of Puck's own list, which only a mouse can use. The rows follow Drag Item of ai2 on 21st.dev.
import { createUsePuck, useGetPuck } from "@puckeditor/core";
import { ArrowDown, ArrowUp, Copy, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { Reorder, useDragControls, useReducedMotion } from "motion/react";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { limits, type Block, type BlockName } from "../../lib/site-blocks";
import { say } from "../../lib/site-editor";
import { allZones, newSpot, pageZone, placesFor, spotOf, zonesOf, type Spot, type Zone } from "../../lib/site-order";
import { blockWords, fieldWords, nameOf } from "../../lib/site-words";
import { ShopContext } from "../site/views";
import { blockShapes } from "../../lib/site-shapes";
import { Pick } from "./pick";
import { useWords } from "./words";
import css from "./editor.module.css";

const usePuck = createUsePuck();

/** What both the list and the page itself can do with a block. */
type Work = {
  mayEdit: boolean;
  /** The place that "Add here" asked for. */
  asked: string | null;
  ask: (zone: string | null) => void;
  choose: (id: string) => void;
  /** One step up (-1) or down (1). */
  step: (id: string, by: number) => void;
  place: (id: string, to: Spot) => void;
  copy: (id: string) => void;
  remove: (id: string) => string | null;
  add: (type: BlockName) => void;
  edit: () => void;
};
const WorkContext = createContext<Work | null>(null);

const contentOf = (state: { data: { content: unknown } }) => state.data.content as Block[];
const find = (content: Block[], id: string) => allZones(content).flatMap(({ list }) => list).find(({ props }) => props.id === id);
export function titleOf({ type, props }: Block, lang: Locale, view: Locale): [name: string, own: string] {
  return [blockWords[type]?.[lang] ?? type, say(props.title ?? props.value ?? (typeof props.items === "object" ? "" : props.text), view).slice(0, 60)];
}

function showOnPage(id: string) {
  // The page needs a moment to draw what was just moved or added.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const frame = document.querySelector<HTMLIFrameElement>("#preview-frame")?.contentDocument;
    frame?.querySelector(`[data-puck-component="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
}

/** Puck's own tabs (Add, Sections, Edit) are plain boxes that only a mouse can press. This makes buttons of them. */
function useTabs() {
  const tab = usePuck(state => state.appState.ui.plugin.current), shown = usePuck(state => state.appState.ui.leftSideBarVisible);
  useEffect(() => {
    const tabs = [...document.querySelectorAll<HTMLElement>('.Puck nav [class*="NavItem-link_"]')];
    const press = (event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); (event.currentTarget as HTMLElement).click(); } };
    for (const one of tabs) {
      one.role = "button";
      one.tabIndex = 0;
      one.ariaPressed = String(/NavItem--active/.test(one.parentElement!.className));
      one.addEventListener("keydown", press);
    }
    return () => { for (const one of tabs) one.removeEventListener("keydown", press); };
  }, [tab, shown]);
}

export function WorkBench({ mayEdit, children }: { mayEdit: boolean; children: React.ReactNode }) {
  const { lang, t } = useWords(), { view } = useContext(ShopContext), now = useGetPuck();
  const [asked, ask] = useState<string | null>(null), [told, tell] = useState("");
  const work = useMemo((): Work => {
    const content = () => contentOf(now().appState), send = (action: Parameters<ReturnType<typeof now>["dispatch"]>[0]) => now().dispatch(action);
    const name = (id: string) => { const block = find(content(), id); return block ? titleOf(block, lang, view)[0] : ""; };
    const select = (spot: Spot | null) => send({ type: "setUi", ui: { itemSelector: spot }, recordHistory: false });
    const choose = (id: string) => { const spot = spotOf(content(), id); if (spot) { select(spot); showOnPage(id); } };
    const place = (id: string, to: Spot) => {
      const from = spotOf(content(), id);
      if (!from || from.zone === to.zone && from.index === to.index) return;
      if (from.zone === to.zone) send({ type: "reorder", sourceIndex: from.index, destinationIndex: to.index, destinationZone: to.zone });
      else send({ type: "move", sourceIndex: from.index, sourceZone: from.zone, destinationIndex: to.index, destinationZone: to.zone });
      choose(id);
      const count = allZones(content()).find(({ zone }) => zone === to.zone)?.list.length ?? 0;
      tell(t(`${name(id)}: المكان ${to.index + 1} من ${count}`, `${name(id)}: place ${to.index + 1} of ${count}`));
    };
    return {
      mayEdit, asked, ask, choose, place,
      step(id, by) {
        const from = spotOf(content(), id), list = from && allZones(content()).find(({ zone }) => zone === from.zone)!.list;
        if (!from || !list || from.index + by < 0) return;
        if (from.index + by >= list.length) return;
        place(id, { zone: from.zone, index: from.index + by });
      },
      copy(id) {
        const from = spotOf(content(), id);
        if (!from) return;
        send({ type: "duplicate", sourceIndex: from.index, sourceZone: from.zone });
        select({ zone: from.zone, index: from.index + 1 });
        tell(t(`نُسخ: ${name(id)}`, `Copied: ${name(id)}`));
      },
      remove(id) {
        const from = spotOf(content(), id);
        if (!from) return null;
        const gone = name(id), list = allZones(content()).find(({ zone }) => zone === from.zone)!.list;
        const next = list[from.index + 1] ?? list[from.index - 1];
        send({ type: "remove", index: from.index, zone: from.zone });
        select(next ? spotOf(content(), next.props.id) : null);
        tell(t(`حُذف: ${gone}. زر التراجع يعيده.`, `Removed: ${gone}. Undo brings it back.`));
        return next?.props.id ?? null;
      },
      add(type) {
        const page = content(), chosen = now().selectedItem?.props.id as string | undefined;
        if (allZones(page).flatMap(({ list }) => list).length >= limits.blocks) return tell(t(`المسموح ${limits.blocks} قسمًا في الصفحة`, `A page can have ${limits.blocks} sections`));
        const spot = newSpot(page, chosen ?? null, asked);
        ask(null);
        send({ type: "insert", componentType: type, destinationIndex: spot.index, destinationZone: spot.zone });
        select(spot);
        const id = allZones(content()).find(({ zone }) => zone === spot.zone)?.list[spot.index]?.props.id;
        if (id) showOnPage(id);
        tell(t(`أُضيف: ${blockWords[type].ar}`, `Added: ${blockWords[type].en}`));
      },
      edit() {
        send({ type: "setUi", ui: innerWidth < 760 ? { plugin: { current: "fields" }, mobilePanelExpanded: true } : { rightSideBarVisible: true }, recordHistory: false });
        setTimeout(() => [...document.querySelectorAll<HTMLElement>("[data-site-fields]")].find(one => one.offsetParent)?.focus(), 50);
      },
    };
  }, [mayEdit, asked, lang, view, t, now]);
  useTabs();
  return <WorkContext.Provider value={work}>{children}<p className="spoken" role="status" data-told>{told}</p></WorkContext.Provider>;
}

type Moved = { id: string; button: string } | null;

function Row({ block, zone, index, count, chosen, back, onDrag, onDrop }: {
  block: Block; zone: string; index: number; count: number; chosen: string | null;
  /** After a move the browser drops the keyboard's place, so the list puts it back. */
  back: React.RefObject<Moved>; onDrag: () => void; onDrop: () => void;
}) {
  const { lang, t } = useWords(), { view } = useContext(ShopContext), work = useContext(WorkContext)!;
  const content = usePuck(state => state.appState.data.content) as Block[];
  const grip = useDragControls(), calm = useReducedMotion();
  const { id } = block.props, [name, own] = titleOf(block, lang, view), on = chosen === id;
  const places = on && work.mayEdit ? placesFor(content, block) : [];
  const go = (button: string, act: () => void) => { back.current = { id, button }; act(); };
  const button = (key: string, words: string, icon: React.ReactNode, act: () => void, off = false) => (
    <button type="button" data-do={key} aria-label={`${words}: ${name}`} title={words} aria-disabled={off || undefined} onClick={() => { if (!off) act(); }}>{icon}</button>
  );
  return (
    <Reorder.Item as="li" value={id} data-row={id} layout="position" dragListener={false} dragControls={grip} className={css.row} onDragStart={onDrag} onDragEnd={onDrop}
      whileDrag={calm ? { zIndex: 2 } : { rotate: -1, scale: 1.02, zIndex: 2 }} transition={calm ? { duration: 0 } : { duration: 0.2, ease: [0.2, 0, 0, 1] }}>
      <div className={css.card} data-on={on || undefined}>
        <div className={css.line}>
          {work.mayEdit && <span className={css.grip} aria-hidden="true" onPointerDown={event => { event.preventDefault(); grip.start(event); }}><GripVertical size={18} /></span>}
          <button type="button" className={css.choose} data-do="choose" aria-pressed={on} onClick={() => work.choose(id)}><b>{name}</b>{own && <span><bdi>{own}</bdi></span>}</button>
          {work.mayEdit && <span className={css.arrows}>
            {button("up", t("إلى الأعلى", "Move up"), <ArrowUp size={18} aria-hidden="true" />, () => go("up", () => work.step(id, -1)), index === 0)}
            {button("down", t("إلى الأسفل", "Move down"), <ArrowDown size={18} aria-hidden="true" />, () => go("down", () => work.step(id, 1)), index === count - 1)}
          </span>}
        </div>
        {on && work.mayEdit && <div className={css.acts}>
          <button type="button" data-do="edit" onClick={work.edit}><Pencil size={16} aria-hidden="true" />{t("تعديل", "Edit")}</button>
          <button type="button" data-do="copy" onClick={() => work.copy(id)}><Copy size={16} aria-hidden="true" />{t("نسخ", "Copy")}</button>
          <button type="button" data-do="remove" onClick={() => { const next = work.remove(id); back.current = next ? { id: next, button: "choose" } : null; }}><Trash2 size={16} aria-hidden="true" />{t("حذف", "Remove")}</button>
          {/* "None" is the page itself, so that every choice of the list is a real place. */}
          {places.length > 1 && <Pick label={t("المكان", "Place")} none={t("الصفحة", "The page")} value={zone === pageZone ? null : zone}
            options={places.flatMap(({ zone, owner, field }): [string, string][] => owner ? [[zone, titleOf(owner, lang, view).filter(Boolean).join(": ") + t("، ", ", ") + nameOf(fieldWords, field, lang, owner.type)]] : [])}
            onChange={next => { const to = next ?? pageZone; go("choose", () => work.place(id, { zone: to, index: places.find(one => one.zone === to)!.list.length })); }} />}
        </div>}
      </div>
      {zonesOf(block).map(one => (
        <div key={one.zone} className={css.inside}>
          <p>{nameOf(fieldWords, one.field, lang, block.type)}</p>
          <Rows zone={one} chosen={chosen} back={back} />
          {work.mayEdit && <button type="button" className={css.here} onClick={() => work.ask(one.zone)} data-add={one.zone}><Plus size={16} aria-hidden="true" />{t("أضف هنا", "Add here")}</button>}
        </div>
      ))}
    </Reorder.Item>
  );
}

function Rows({ zone: { zone, list }, chosen, back }: { zone: Zone; chosen: string | null; back: React.RefObject<Moved> }) {
  const work = useContext(WorkContext)!, box = useRef<HTMLUListElement>(null);
  // While a row is carried the list has its own order. The page changes once, when the row is let go.
  const [order, setOrder] = useState<string[] | null>(null), [held, setHeld] = useState<string | null>(null);
  const [gap, setGap] = useState<{ top: number; height: number } | null>(null);
  const byId = new Map(list.map(block => [block.props.id, block])), ids = order?.filter(id => byId.has(id)) ?? list.map(({ props }) => props.id);
  // Measured without the row's own movement, so this is the place where it lands.
  useLayoutEffect(() => {
    const row = held && [...box.current?.children ?? []].find(one => (one as HTMLElement).dataset.row === held) as HTMLElement | undefined;
    setGap(row ? { top: row.offsetTop, height: row.offsetHeight } : null);
  }, [held, order]);
  if (!list.length) return null;
  return (
    <Reorder.Group as="ul" axis="y" ref={box} values={ids} onReorder={setOrder} className={css.rows}>
      {gap && <li aria-hidden="true" className={css.gap} style={{ top: gap.top, height: gap.height }} />}
      {ids.map((id, index) => <Row key={id} block={byId.get(id)!} zone={zone} index={index} count={ids.length} chosen={chosen} back={back}
        onDrag={() => setHeld(id)} onDrop={() => { setHeld(null); setOrder(null); if (order) work.place(id, { zone, index: order.indexOf(id) }); }} />)}
    </Reorder.Group>
  );
}

/** Stands in the place of Puck's "outline". */
export function SectionList() {
  const { t } = useWords(), work = useContext(WorkContext)!;
  const content = usePuck(state => state.appState.data.content) as Block[], chosen = usePuck(state => state.selectedItem?.props.id as string | undefined) ?? null;
  const dispatch = usePuck(state => state.dispatch), back = useRef<Moved>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!back.current) return;
    const { id, button } = back.current;
    back.current = null;
    box.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"] [data-do="${button}"]`)?.focus();
  }, [content, chosen]);
  useEffect(() => { if (work.asked) dispatch({ type: "setUi", ui: { plugin: { current: "blocks" } }, recordHistory: false }); }, [work.asked, dispatch]);
  return (
    <div className={css.sections} ref={box}>
      <h2>{t("أقسام الصفحة", "Sections of the page")}</h2>
      {content.length ? <Rows zone={{ zone: pageZone, list: content }} chosen={chosen} back={back} />
        : <p className={css.hint}>{t("الصفحة فارغة. أضف أول قسم من «إضافة».", "The page is empty. Add the first section from \"Add\".")}</p>}
    </div>
  );
}

/** Around Puck's list of blocks to add. A press or Enter adds; dragging works as before. */
export function AddList({ children }: { children: React.ReactNode }) {
  const { lang, t } = useWords(), { view } = useContext(ShopContext), work = useContext(WorkContext)!;
  const content = usePuck(state => state.appState.data.content) as Block[], chosen = usePuck(state => state.selectedItem) as Block | null | undefined;
  const asked = work.asked && allZones(content).find(({ zone }) => zone === work.asked);
  const typeAt = (at: EventTarget) => (at as Element).closest("[data-puck-drawer-item]")?.querySelector<HTMLElement>("[data-block]")?.dataset.block as BlockName | undefined;
  if (!work.mayEdit) return <></>;
  return (
    <div className={css.adding} onClick={event => { const type = typeAt(event.target); if (type) work.add(type); }}
      onKeyDown={event => { const type = event.key === "Enter" || event.key === " " ? typeAt(event.target) : undefined; if (type) { event.preventDefault(); if (!event.repeat) work.add(type); } }}>
      <p className={css.where}>{asked ? <>{t("يُضاف داخل: ", "Goes into: ")}<b>{asked.owner && blockWords[asked.owner.type][lang]}, {nameOf(fieldWords, asked.field, lang, asked.owner?.type)}</b> <button type="button" onClick={event => { event.stopPropagation(); work.ask(null); }}>{t("إلغاء", "Cancel")}</button></>
        : chosen ? <>{t("يُضاف بعد: ", "Goes after: ")}<b>{titleOf(chosen, lang, view)[0]}</b></> : t("يُضاف في آخر الصفحة. أو اسحبه إلى مكانه.", "Goes to the end of the page. Or drag it to its place.")}</p>
      {children}
    </div>
  );
}

/** One block to add: a small drawn picture of its shape, and its name. */
export function AddItem({ name }: { name: string; children: React.ReactNode }) {
  const { lang, t } = useWords(), place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The part that takes the keyboard belongs to Puck, and speaks English about dragging with the space bar, which does not work there.
    const item = place.current!.closest("[data-puck-drawer-item]");
    item?.setAttribute("aria-roledescription", t("قسم يُضاف", "section to add"));
    item?.setAttribute("aria-describedby", "");
  }, [t]);
  const type = name as BlockName;
  return (
    <div ref={place} data-block={name} className={css.tile}>
      <svg viewBox="0 0 72 44" aria-hidden="true">{blockShapes[type].map((piece, at) => piece.length === 2 ? <path key={at} d={piece[1]} data-tone={piece[0]} />
        : <rect key={at} data-tone={piece[0]} x={piece[1]} y={piece[2]} width={piece[3]} height={piece[4]} rx={piece[5]} />)}</svg>
      <span>{blockWords[type][lang]}</span>
    </div>
  );
}

/** The page itself with the keyboard: Tab goes from section to section, Enter chooses, Alt with an arrow moves. */
export function PageKeys({ children, document: page }: { children: React.ReactNode; document?: Document }) {
  const { lang, t } = useWords(), { view } = useContext(ShopContext), work = useContext(WorkContext), now = useGetPuck();
  useEffect(() => {
    if (!page) return;
    // Puck copies the attributes of <html> into the frame once, just after this. When a question opens at that moment, `data-hold`
    // (components/store/question.ts) is one of them, and nothing would ever end it here. The page around the frame has it too, and that is enough.
    const watch = new MutationObserver(() => page.documentElement.removeAttribute("data-hold"));
    watch.observe(page.documentElement, { attributeFilter: ["data-hold"] });
    return () => watch.disconnect();
  }, [page]);
  useEffect(() => {
    if (!page || !work) return;
    const at = (event: Event) => (event.target as Element | null)?.closest?.("[data-puck-component]") as HTMLElement | null;
    const enter = (event: Event) => {
      const here = at(event), block = here && find(contentOf(now().appState), here.dataset.puckComponent!);
      if (!block) return;
      here.setAttribute("aria-label", titleOf(block, lang, view).filter(Boolean).join(": "));
      here.setAttribute("aria-roledescription", t("قسم", "section"));
      here.setAttribute("aria-describedby", "");
    };
    const press = (event: KeyboardEvent) => {
      const here = at(event), id = here?.dataset.puckComponent;
      if (!id || event.target !== here) return;
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); work.choose(id); }
      else if (work.mayEdit && event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        work.step(id, event.key === "ArrowUp" ? -1 : 1);
        requestAnimationFrame(() => requestAnimationFrame(() => page.querySelector<HTMLElement>(`[data-puck-component="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })));
      }
    };
    page.addEventListener("focusin", enter);
    page.addEventListener("keydown", press);
    return () => { page.removeEventListener("focusin", enter); page.removeEventListener("keydown", press); };
  }, [page, work, lang, view, t, now]);
  return <>{children}</>;
}

/** Around the fields, so that "Edit" can bring the keyboard here. */
export function FieldsPlace({ children }: { children: React.ReactNode }) {
  const { lang, t } = useWords(), chosen = usePuck(state => state.selectedItem) as Block | null | undefined;
  return <div data-site-fields tabIndex={-1} role="group" aria-label={chosen ? blockWords[chosen.type]?.[lang] : t("الصفحة كلها", "The whole page")} className={css.fields}>{children}</div>;
}
