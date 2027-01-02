"use client";

import { Check, Minus } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import { countProducts } from "../../../../lib/count";
import { choiceLimit, choiceName, choiceValue, withChoice } from "./vendor-product-choice-address";
import { currentChoiceGeneration } from "./vendor-business-choice";
import { pickAddressedProducts } from "./vendor-business-choice-state";
import own from "./vendor-products.module.css";
import { OpeningLink } from "./vendor-supplier-choice";

const countId = "choose-count", pageBoxId = "choose-page";

const Choice = createContext<{
  /** The numbers of the chosen products, and how many of them the search or filter hides. */
  numbers: number[];
  hidden: number;
  /** The numbers on this page of the list. */
  rows: number[];
  /** The choice as the address has it. */
  value: string;
  /** The address had more than the limit, and nothing was changed since. */
  inPart: boolean;
  choose: (numbers: number[]) => void;
}>({ numbers: [], hidden: 0, rows: [], value: "", inPart: false, choose: () => {} });

/** The products chosen in the list. Their place is the address, so that they come back with it: after another window, for
 * which FactoryProtected takes all of this away, after a reload and sign-in. Choosing changes no product.
 * `holder` and `chosen` are from readProductChoice(). A number that is neither in `chosen` nor in `rows` is no product of
 * this store and does not count. */
export function ProductChoices({ holder, session, store, chosen, rows, children }: {
  holder: string; session: string; store: string; chosen: { number: number; shown: boolean }[]; rows: number[]; children: ReactNode;
}) {
  const shown = new Map([...chosen.map(item => [item.number, item.shown] as const), ...rows.map(number => [number, true] as const)]);
  // Never drawn on the server: FactoryProtected shows nothing before the session is checked in the browser.
  const [picked, setPicked] = useState({ holder, numbers: [] as number[], inPart: false });
  useLayoutEffect(() => {
    const values = new URLSearchParams(location.search).getAll(choiceName);
    setPicked(pickAddressedProducts(values, holder, currentChoiceGeneration(session, store)));
  }, [holder, session, store]);
  const numbers = picked.numbers.filter(number => shown.has(number));
  function choose(next: number[]) {
    // With null, Next.js takes the new address over. With its own state it would write the old one back later.
    history.replaceState(null, "", withChoice(location.pathname + location.search, choiceValue(picked.holder, next)));
    setPicked({ holder: picked.holder, numbers: next, inPart: false });
  }
  return <Choice value={{ numbers, hidden: numbers.filter(number => !shown.get(number)).length, rows, value: choiceValue(picked.holder, numbers),
    inPart: picked.inPart, choose }}>
    {children}
  </Choice>;
}

/** In the row of a product, to choose it. `nameId` is the element with its name. */
export function ProductTick({ number, nameId }: { number: number; nameId: string }) {
  const { numbers, choose } = useContext(Choice);
  const checked = numbers.includes(number);
  const off = !checked && numbers.length >= choiceLimit;
  return <label className={styles.productCheckbox}>
    <span className={styles.productCheckboxTarget}>
      <input id={"choose-" + number} type="checkbox" checked={checked} disabled={off} aria-labelledby={nameId}
        aria-describedby={off ? countId : undefined}
        onChange={() => choose(checked ? numbers.filter(other => other !== number) : [...numbers, number])} />
      <span className={styles.productCheckboxMark} aria-hidden="true">{checked && <Check size={14} />}</span>
    </span>
  </label>;
}

/** Over the list: all of this page, how many are chosen, and the end of the choice. Without a list only while something is chosen. */
export function ProductChoiceBar({ lang, children }: { lang: Locale; children?: ReactNode }) {
  const { numbers, hidden, rows, inPart, choose } = useContext(Choice);
  // What the box of the page could not take. The next change of the choice ends the message.
  const [refused, setRefused] = useState<{ after: number[]; left: number; room: number } | null>(null);
  const [cleared, setCleared] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const left = rows.filter(number => !numbers.includes(number));
  const room = choiceLimit - numbers.length;
  const all = left.length === 0;
  const mixed = !all && left.length < rows.length;
  if (!rows.length && !numbers.length && !inPart && !cleared && !children) return null;

  function choosePage() {
    if (all) choose(numbers.filter(number => !rows.includes(number)));
    else if (left.length <= room) choose([...numbers, ...left]);
    // A part of the page would be a choice that nobody made.
    else setRefused({ after: numbers, left: left.length, room });
  }
  function clear(event: MouseEvent) {
    choose([]);
    setCleared(true);
    // With a pointer the page stays where it is. With the keyboard it goes to where the focus is.
    document.getElementById(rows.length ? pageBoxId : countId)?.focus({ preventScroll: event.detail > 0 });
  }

  const notes = [
    hidden > 0 && t(`${hidden} منها يخفيها البحث أو الفلتر`, `${hidden} of them hidden by the search or filter`),
    // True however many of the first hundred are products of this store.
    inPart && t(`في الرابط أكثر من ${choiceLimit} اختيار، وقُرئ أول ${choiceLimit} منها فقط`,
      `The link has more than ${choiceLimit} choices, and only the first ${choiceLimit} were read`),
    room === 0 && t("هذا أقصى عدد يمكن اختياره", "This is the most you can choose"),
    refused?.after.join() === numbers.join() && refused && t(
      `لم نضف شيئًا. غير المحدد في الصفحة: ${countProducts(refused.left, lang)}، والمتاح إضافته: ${countProducts(refused.room, lang)}`,
      `Nothing was added. Not selected on this page: ${countProducts(refused.left, lang)}. Room for: ${countProducts(refused.room, lang)}`),
  ].filter(Boolean);
  return <div className={own.bar} data-testid="choice-bar">
    {rows.length > 0 && <label className={`${styles.productCheckbox} ${own.pageBox}`}>
      <span className={styles.productCheckboxTarget}>
        <input id={pageBoxId} type="checkbox" checked={all} disabled={!all && room === 0} aria-describedby={countId}
          ref={node => { if (node) node.indeterminate = mixed; }} onChange={choosePage} />
        <span className={styles.productCheckboxMark} aria-hidden="true">{mixed ? <Minus size={14} /> : all && <Check size={14} />}</span>
      </span>
      <span>{t("اختر كل ما في الصفحة", "Select all on this page")}</span>
    </label>}
    <p id={countId} className={own.count} role="status" tabIndex={-1} data-testid="choice-count" data-chosen={numbers.length} data-hidden={hidden}>
      <strong>{t(`${numbers.length} محدد`, `${numbers.length} selected`)}</strong>
      {notes.map((note, n) => <span key={n}> · {note}</span>)}
    </p>
    {numbers.length > 0 && <button id="choose-clear" type="button" className={`${styles.textButton} ${own.clear}`} data-testid="choice-clear" onClick={clear}>
      {t("إلغاء الاختيار", "Clear selection")}</button>}
    {children}
  </div>;
}

/** A link that takes the choice along. With an id, the browser's Back returns the keyboard to it. */
export function ProductChoiceLink({ href, ...props }: ComponentPropsWithoutRef<"a"> & { href: string }) {
  return <OpeningLink {...props} href={withChoice(href, useContext(Choice).value)} />;
}

/** The choice as a field of the search form. */
export function ProductChoiceField() {
  const { value } = useContext(Choice);
  return value && <input type="hidden" name={choiceName} value={value} />;
}

export function ProductExportActions({ lang, store, accountId, filters, hasMatches }: {
  lang: Locale; store: string; accountId: string;
  filters: { search: string; status: string; period: string }; hasMatches: boolean;
}) {
  const { numbers } = useContext(Choice);
  const [state, setState] = useState<"idle" | "busy" | "started" | "denied" | "missing" | "failed">("idle");
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const messages = {
    idle: "",
    busy: t("جارٍ تجهيز ملف المنتجات…", "Preparing the product file…"),
    started: t("بدأ تنزيل ملف المنتجات.", "Product download started."),
    denied: t("لم يعد تصدير المنتجات متاحًا لهذا الحساب.", "Product export is no longer available to this account."),
    missing: t("بعض المنتجات المحددة لم تعد متاحة. حدّث القائمة وحاول مرة أخرى.", "Some selected products are unavailable. Refresh the list and try again."),
    failed: t("تعذّر تصدير المنتجات. حاول مرة أخرى.", "Couldn’t export products. Try again."),
  };

  async function download(mode: "filtered" | "selected") {
    if (state === "busy") return;
    setState("busy");
    try {
      const response = await fetch(`/api/vendor/catalog-export/${encodeURIComponent(store)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-souqak-account": accountId },
        body: JSON.stringify(mode === "filtered" ? { mode, filters } : { mode, numbers }),
      });
      if (!response.ok) {
        if ([401, 403, 409].includes(response.status)) setState("denied");
        else if (response.status === 404 && mode === "selected") setState("missing");
        else setState("failed");
        return;
      }
      if (!response.headers.get("Content-Type")?.startsWith("text/csv")) {
        setState("failed");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "products.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState("started");
    } catch {
      setState("failed");
    }
  }

  return <div className={own.exportActions}>
    <button type="button" className={styles.secondary} disabled={!hasMatches} aria-disabled={state === "busy" || undefined}
      onClick={() => void download("filtered")}>{t("تصدير نتائج التصفية", "Export filtered products")}</button>
    <button type="button" className={styles.secondary} disabled={!numbers.length} aria-disabled={state === "busy" || undefined}
      onClick={() => void download("selected")}>{t("تصدير المنتجات المحددة", "Export selected products")}</button>
    <span role="status">{messages[state]}</span>
  </div>;
}
