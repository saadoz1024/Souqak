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
) {
  const width = Math.min(w - 16, Math.max(minWidth, rect.width));
  const left = Math.max(
    8,
    Math.min(w - width - 8, rtl ? rect.right - width : rect.left),
  );
  const above = rect.top - 14,
    below = h - rect.bottom - 14;
  const flip = below < 264 && above > below;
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
  ...props
}: ComponentPropsWithoutRef<"select"> & {
  categoryInfo?: ReadonlyMap<string, { image: string; count: number }>;
  swatches?: ReadonlyMap<string, string>;
}) {
  const menuWidth = categoryInfo ? 312 : 220;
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
    listId = uid + "-options";
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState(-1);
  const [active, setActive] = useState<number | null>(null);
  const enhance = !hidden && !multiple && !(size && size > 1);
  const ready = enhance && items.length > 0;
  const open = ready && !disabled && active !== null;
  const aria = Object.fromEntries(
    Object.entries(props).filter(([key]) => key.startsWith("aria-")),
  );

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
    const place = () => {
      const rect = button.getBoundingClientRect();
      if (
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight ||
        rect.right <= 0 ||
        rect.left >= document.documentElement.clientWidth
      ) {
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
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, menuWidth]);

  useLayoutEffect(() => {
    if (open && active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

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
    trigger.current?.focus({ preventScroll: true });
    setActive(
      items[selected] && !items[selected].disabled
        ? selected
        : move(items, -1, 1),
    );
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

  return (
    <>
      {ready && (
        <button
          {...aria}
          type="button"
          role="combobox"
          id={id ?? uid}
          ref={trigger}
          dir={dir}
          tabIndex={props.tabIndex}
          title={props.title}
          className={[styles.trigger, className].filter(Boolean).join(" ")}
          disabled={disabled}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-required={props.required || props["aria-required"]}
          aria-activedescendant={
            open && active >= 0 ? listId + "-" + active : undefined
          }
          onClick={() => {
            if (open) setActive(null);
            else expand();
          }}
          onKeyDown={keyboard}
          onBlur={() => setActive(null)}
        >
          <span className={swatches ? styles.swatchLabel : undefined}>
            {swatches && (
              <span
                aria-hidden="true"
                className={styles.swatch}
                style={{ backgroundColor: swatches.get(items[selected]?.value) }}
              />
            )}
            {items[selected]?.label}
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      )}
      <select
        {...props}
        ref={native}
        id={ready ? undefined : id}
        hidden={ready || hidden}
        tabIndex={ready ? -1 : props.tabIndex}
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
      {open &&
        createPortal(
          <div
            ref={list}
            className={styles.list}
            role="listbox"
            id={listId}
            aria-label={props["aria-label"]}
            aria-labelledby={props["aria-label"] ? undefined : (id ?? uid)}
            onMouseDown={(e) => e.preventDefault()}
          >
            {items.map(({ label, disabled, value }, i) => {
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
            })}
          </div>,
          // An open dialog lets nothing outside itself be seen or pressed.
          trigger.current?.closest("dialog,header,main") ?? document.body,
        )}
    </>
  );
}
