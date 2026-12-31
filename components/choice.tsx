"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import styles from "./choice.module.css";

type Item = { label: string; value: string; disabled: boolean };
const preferredMenuHeight = 264;

function move(items: Item[], from: number, step: number) {
  for (let i = from + step; i >= 0 && i < items.length; i += step)
    if (!items[i].disabled) return i;
  return items[from] && !items[from].disabled ? from : -1;
}

function findPrefix(items: Item[], from: number, prefix: string) {
  const query = prefix.toLocaleLowerCase();
  for (let n = 1; n <= items.length; n++) {
    const i = (from + n) % items.length;
    if (
      !items[i].disabled &&
      items[i].label.trim().toLocaleLowerCase().startsWith(query)
    )
      return i;
  }
  return -1;
}

function position(
  rect: DOMRect,
  rtl: boolean,
  w: number,
  h: number,
  minWidth: number,
  preferBelow: boolean,
) {
  const width = Math.min(w - 16, Math.max(minWidth, rect.width));
  const left = Math.max(
    8,
    Math.min(w - width - 8, rtl ? rect.right - width : rect.left),
  );
  const above = rect.top - 14,
    below = h - rect.bottom - 14;
  const flip = !preferBelow && below < preferredMenuHeight && above > below;
  return {
    left,
    width,
    maxHeight: Math.min(320, Math.max(0, flip ? above : below)),
    bottom: flip ? h - rect.top + 6 : undefined,
    top: flip ? undefined : rect.bottom + 6,
  };
}

// Start with a usable native select. Read its resolved labels, disabled groups
// and default selection after hydration instead of reinterpreting option JSX.
export function Choice({
  categoryInfo,
  swatches,
  filter,
  preferBelowOnPhone = false,
  ...props
}: ComponentPropsWithoutRef<"select"> & {
  categoryInfo?: ReadonlyMap<string, { image: string; count: number }>;
  swatches?: ReadonlyMap<string, string>;
  preferBelowOnPhone?: boolean;
  filter?: {
    label: string;
    empty: string;
    initial: string;
    popupLabel?: string;
    onCollapse?: (button: HTMLButtonElement) => void;
  };
}) {
  const menuWidth = categoryInfo || filter ? 312 : 220;
  const {
    id,
    disabled,
    hidden,
    multiple,
    size,
    value,
    children,
    className,
    dir,
  } = props;
  const uid = useId(),
    listId = uid + "-options",
    popupId = uid + "-popup";
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const search = useRef({ text: "", time: 0 });
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState(-1);
  const [active, setActive] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const enhance = !hidden && !multiple && !(size && size > 1);
  const ready = enhance && items.length > 0;
  const hasTrigger = enhance && (ready || Boolean(filter));
  const onCollapse = filter?.onCollapse;
  const open = ready && !disabled && active !== null;
  const needle = query.trim().toLocaleLowerCase();
  const matches = filter && needle ? items.map(item => item.label.toLocaleLowerCase().includes(needle)) : null;
  const aria = Object.fromEntries(
    Object.entries(props).filter(([key]) => key.startsWith("aria-")),
  );

  const popupName = filter?.popupLabel ? { "aria-label": filter.popupLabel } : {
    "aria-label": props["aria-label"],
    "aria-labelledby": props["aria-labelledby"] || (props["aria-label"] ? undefined : id ?? uid),
  };

  useLayoutEffect(() => {
    const el = native.current!;
    if (!enhance) return;
    if (el === document.activeElement)
      queueMicrotask(() => trigger.current?.focus({ preventScroll: true }));
    setItems(
      Array.from(el.options, (o) => ({
        label: o.label,
        value: o.value,
        disabled: o.matches(":disabled") || o.hidden,
      })),
    );
    setSelected(el.selectedIndex);
    const reset = () =>
      queueMicrotask(() => {
        if (value !== undefined) el.value = String(value);
        setSelected(el.selectedIndex);
        setActive(null);
      });
    const form = el.form;
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [children, enhance, value, props.form]);

  useLayoutEffect(() => {
    if (!open) {
      setActive(null);
      return;
    }
    const button = trigger.current!,
      menu = list.current!;
    const preferBelow = () =>
      preferBelowOnPhone && window.matchMedia("(max-width: 600px)").matches;
    if (
      preferBelow() &&
      window.innerHeight - button.getBoundingClientRect().bottom < preferredMenuHeight
    ) {
      button.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }
    const place = () => {
      const rect = button.getBoundingClientRect();
      if (
        !rect.width ||
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.right <= 0 ||
        rect.left >= document.documentElement.clientWidth
      ) {
        if (!button.getClientRects().length && menu.contains(document.activeElement)) onCollapse?.(button);
        setActive(null);
        return;
      }
      const rtl = getComputedStyle(button).direction === "rtl";
      menu.dir = rtl ? "rtl" : "ltr";
      const { left, width, maxHeight, top, bottom } = position(
        rect,
        rtl,
        document.documentElement.clientWidth,
        window.innerHeight,
        menuWidth,
        preferBelow(),
      );
      Object.assign(menu.style, {
        left: left + "px",
        width: width + "px",
        maxHeight: maxHeight + "px",
        top: top === undefined ? "auto" : top + "px",
        bottom: bottom === undefined ? "auto" : bottom + "px",
      });
    };
    const outside = (e: PointerEvent) => {
      if (
        !button.contains(e.target as Node) &&
        !menu.contains(e.target as Node)
      )
        setActive(null);
    };
    place();
    filterInput.current?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, menuWidth, onCollapse, preferBelowOnPhone]);

  useLayoutEffect(() => {
    if (open && active >= 0)
      document.getElementById(listId + "-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, listId, open]);

  function commit(index: number) {
    const el = native.current!;
    if (!items[index] || items[index].disabled) return;
    setActive(null);
    if (el.selectedIndex === index) return;
    el.selectedIndex = index;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function expand() {
    search.current.text = "";
    setQuery("");
    trigger.current?.focus({ preventScroll: true });
    setActive(
      items[selected] && !items[selected].disabled
        ? selected
        : move(items, -1, 1),
    );
  }
  function filterKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const key = event.key;
    if (key === "Tab" && event.shiftKey) {
      event.preventDefault();
      setActive(null);
      trigger.current?.focus({ preventScroll: true });
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const step = key === "ArrowDown" ? 1 : -1;
      const available = matches ? items.map((item, index) =>
        matches[index] ? item : { ...item, disabled: true }) : items;
      const from = active !== null && active >= 0 ? active : step === 1 ? -1 : items.length;
      setActive(move(available, from, step));
    } else if (key === "Enter" || key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (key === "Enter") {
        if (active === null || active < 0 || matches?.[active] === false) return;
        commit(active);
      } else setActive(null);
      trigger.current?.focus({ preventScroll: true });
    }
  }
  function keyboard(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey) return;
    const key = e.key,
      current = active ?? selected;
    if (key === "Tab") {
      setActive(null);
      return;
    }
    if (key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setActive(null);
      }
      return;
    }
    if (key === "Enter" || key === " " || (e.altKey && key === "ArrowDown")) {
      e.preventDefault();
      if (!open) expand();
      else if (active >= 0) commit(active);
      else setActive(null);
      return;
    }
    let index = -1;
    if (key === "Home") index = move(items, -1, 1);
    else if (key === "End") index = move(items, items.length, -1);
    else if (key === "ArrowUp" || key === "ArrowDown")
      index = move(items, current, key === "ArrowUp" ? -1 : 1);
    else if (!e.altKey && key.length === 1) {
      const now = performance.now();
      const prior = now - search.current.time < 650 ? search.current.text : "";
      const text = prior === key ? key : prior + key;
      search.current = { time: now, text };
      index = findPrefix(items, text.length > 1 ? current - 1 : current, text);
    } else return;
    e.preventDefault();
    if (index >= 0) {
      if (open) setActive(index);
      else commit(index);
    }
  }

  const options = open && items.map(({ label, disabled, value }, i) => {
    if (matches?.[i] === false) return null;
    const cover = categoryInfo?.get(value);
    const swatch = swatches?.get(value);
    return (
      <div
        data-category={cover ? value : undefined}
        key={i}
        id={listId + "-" + i}
        role="option"
        aria-selected={i === selected}
        aria-disabled={disabled}
        data-active={i === active}
        className={styles.option}
        onClick={() => {
          if (!disabled) {
            trigger.current?.focus({ preventScroll: true });
            commit(i);
          }
        }}
      >
        {cover && (
          <img src={cover.image} width={38} height={38} alt="" />
        )}
        <span className={swatch ? styles.swatchLabel : undefined}>
          {swatch && (
            <span
              aria-hidden="true"
              className={styles.swatch}
              style={{ backgroundColor: swatch }}
            />
          )}
          {label}
        </span>
        {cover && <small aria-hidden="true">{cover.count}</small>}
        {i === selected && <Check size={18} aria-hidden="true" />}
      </div>
    );
  });

  return (
    <>
      {hasTrigger && (
        <button
          {...aria}
          type="button"
          role={filter ? undefined : "combobox"}
          id={id ?? uid}
          ref={trigger}
          dir={dir}
          tabIndex={props.tabIndex}
          title={props.title}
          className={[styles.trigger, filter && styles.compactTrigger, className].filter(Boolean).join(" ")}
          disabled={disabled || !ready}
          aria-expanded={open}
          aria-haspopup={filter ? "dialog" : props["aria-haspopup"]}
          aria-controls={open ? filter ? popupId : listId : undefined}
          aria-describedby={filter
            ? [props["aria-describedby"], uid + "-selection"].filter(Boolean).join(" ")
            : props["aria-describedby"]}
          aria-required={filter ? undefined : props.required || props["aria-required"]}
          aria-activedescendant={
            !filter && open && active >= 0 ? listId + "-" + active : undefined
          }
          onClick={() => {
            if (open) setActive(null);
            else expand();
          }}
          onKeyDown={filter ? event => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            expand();
          } : keyboard}
          onBlur={filter ? undefined : () => setActive(null)}
        >
          <span className={swatches ? styles.swatchLabel : undefined}
            id={filter ? uid + "-selection" : undefined} title={filter ? items[selected]?.label : undefined}>
            {swatches && (
              <span
                aria-hidden="true"
                className={styles.swatch}
                style={{ backgroundColor: swatches.get(items[selected]?.value) }}
              />
            )}
            {items[selected]?.label ?? filter?.initial}
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      )}
      <select
        {...props}
        ref={native}
        id={hasTrigger ? undefined : id}
        hidden={hasTrigger || hidden}
        tabIndex={hasTrigger ? -1 : props.tabIndex}
        onChange={(e) => {
          setSelected(e.currentTarget.selectedIndex);
          props.onChange?.(e);
          if (value !== undefined)
            queueMicrotask(() => {
              if (native.current) setSelected(native.current.selectedIndex);
            });
        }}
        onInvalid={(e) => {
          props.onInvalid?.(e);
          if (ready && !e.defaultPrevented) {
            e.preventDefault();
            trigger.current?.focus();
          }
        }}
      />
      {open && filter && (
        <div ref={list} className={`${styles.list} ${styles.filterPopup}`} role="dialog" id={popupId}
          {...popupName}
          onBlur={event => {
            const button = trigger.current;
            if (event.currentTarget.contains(event.relatedTarget) || event.relatedTarget === button) return;
            if (!event.relatedTarget && button && !button.getClientRects().length && document.hasFocus())
              onCollapse?.(button);
            setActive(null);
          }}>
          <input ref={filterInput} type="text" role="combobox" dir="auto" autoComplete="off"
            className={styles.filterInput} aria-label={filter.label} placeholder={filter.label}
            aria-autocomplete="list" aria-expanded="true" aria-controls={listId}
            aria-activedescendant={active >= 0 && matches?.[active] !== false ? listId + "-" + active : undefined}
            value={query} onChange={event => {
              setQuery(event.target.value);
              setActive(-1);
            }} onKeyDown={filterKeys} />
          <div role="listbox" id={listId} {...popupName} tabIndex={-1}
            onMouseDown={event => event.preventDefault()}>
            {options}
          </div>
          {matches && !matches.includes(true) && <p role="status" className={styles.filterEmpty}>{filter.empty}</p>}
        </div>
      )}
      {open && !filter &&
        createPortal(
          <div
            ref={list}
            className={styles.list}
            role="listbox"
            id={listId}
            {...popupName}
            onMouseDown={(e) => e.preventDefault()}
          >
            {options}
          </div>,
          trigger.current?.closest("header,main") ?? document.body,
        )}
    </>
  );
}
