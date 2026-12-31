"use client";

import { Check } from "lucide-react";
import { createContext, useContext, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import { keepOpeningPlace } from "./opening-place";
import compare from "./vendor-supplier-compare.module.css";
import { choiceLimit, choiceName, chosenSuppliers, withChoice } from "./vendor-suppliers-filter";

/** All the browser learns about a supplier here. `shown` is false when the filter hides it. */
export type ChoosableSupplier = { id: string; name: string; shown: boolean };

const Chosen = createContext<{ chosen: ChoosableSupplier[]; choose: (ids: string[]) => void }>({ chosen: [], choose: () => {} });
const addressed = () => new URLSearchParams(location.search).getAll(choiceName);

/** The suppliers chosen for the comparison. Their place is the address, so that they come back with it: after another
 * window, for which FactoryProtected takes all of this away, after Back, a reload and sign-in.
 * `suppliers` are the ones in the results and the chosen ones that the filter hides. */
export function SupplierChoices({ suppliers, children }: { suppliers: ChoosableSupplier[]; children: ReactNode }) {
  // Never drawn on the server: FactoryProtected shows nothing before the session is checked in the browser.
  const [ids, setIds] = useState(() => typeof location === "undefined" ? [] : addressed());
  function choose(next: string[]) {
    // With null, Next.js takes the new address over. With its own state it would write the old one back later.
    history.replaceState(null, "", withChoice(location.pathname + location.search, next));
    setIds(next);
  }
  return <Chosen value={{ chosen: chosenSuppliers(suppliers, ids), choose }}>{children}</Chosen>;
}

/** In the card of a supplier, to choose it. `nameId` is the element with its name. */
export function SupplierChoice({ lang, id, nameId }: { lang: Locale; id: string; nameId: string }) {
  const { chosen, choose } = useContext(Chosen);
  const ids = chosen.map(supplier => supplier.id);
  const checked = ids.includes(id);
  const off = !checked && ids.length >= choiceLimit;
  const wordId = "choose-word-" + id;
  return <label className={`${styles.productCheckbox} ${compare.choice}`} data-testid={"compare-choose-" + id}>
    <span className={styles.productCheckboxTarget}>
      <input id={"choose-" + id} type="checkbox" checked={checked} disabled={off} aria-labelledby={`${wordId} ${nameId}`}
        aria-describedby={off ? "compare-hint" : undefined}
        onChange={() => choose(checked ? ids.filter(other => other !== id) : [...ids, id])} />
      <span className={styles.productCheckboxMark}>{checked && <Check aria-hidden="true" size={14} />}</span>
    </span>
    <span id={wordId}>{lang === "ar" ? "مقارنة" : "Compare"}</span>
  </label>;
}

/** Between the filter and the list while something is chosen, also when the filter hides it.
 * `address` is the list with its filter. `afterId` gets the keyboard when the choice is cleared and the bar goes. */
export function SupplierChoiceBar({ lang, address, afterId }: { lang: Locale; address: string; afterId: string }) {
  const { chosen, choose } = useContext(Chosen);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const number = (value: number) => value.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB");
  const ids = chosen.map(supplier => supplier.id);
  const full = ids.length === choiceLimit;
  const count = t(`اخترت ${number(ids.length)} من ${number(choiceLimit)}.`, `${number(ids.length)} of ${number(choiceLimit)} chosen.`);
  const hint = !full ? t("اختر مورّدًا آخر للمقارنة.", "Choose one more to compare.")
    : chosen.some(({ shown }) => shown) ? t("أزل اختيارًا لتختار مورّدًا آخر.", "Untick one to choose another.")
      : t("ألغِ الاختيار لتختار غيرهما.", "Clear the choice to choose others.");
  function clear(event: MouseEvent) {
    choose([]);
    // With a pointer the page stays where it is. With the keyboard it goes to where the focus is.
    document.getElementById(afterId)?.focus({ preventScroll: event.detail > 0 });
  }
  const open = t("قارن المورّدَين", "Compare suppliers");
  return <>
    {/* Always there, because a screen reader only reads out what changes inside something it already knows. */}
    <p role="status" className={compare.spoken}>{ids.length > 0 && `${count} ${hint}`}</p>
    {ids.length > 0 && <div className={compare.bar} data-testid="compare-bar">
      <div className={compare.told}>
        <p className={compare.names}>{chosen.map(({ id, name }, n) => <span key={id}>{n > 0 && t(" و", " and ")}<bdi>{name}</bdi></span>)}</p>
        <p className={compare.hint} id="compare-hint">{count} {hint}</p>
      </div>
      <div className={compare.controls}>
        <button type="button" className={styles.textButton} data-testid="compare-clear" onClick={clear}>{t("إلغاء الاختيار", "Clear choice")}</button>
        {full ? <OpeningLink id="compare-open" className={styles.primary} data-testid="compare-open"
          href={withChoice(address + ids.map(id => "&compare=" + encodeURIComponent(id)).join(""), ids)}>{open}</OpeningLink>
          : <button type="button" className={`${styles.primary} ${compare.off}`} data-testid="compare-open" disabled aria-describedby="compare-hint">{open}</button>}
      </div>
    </div>}
  </>;
}

/** A link that the browser's Back returns to, by its id in the address. This page is drawn again then, and without it the
 * keyboard would start at the top. With `keepPlace`, Back also restores the exact scroll. */
export function OpeningLink({ id, keepPlace, ...props }: ComponentPropsWithoutRef<"a"> & { keepPlace?: boolean }) {
  return <a {...props} id={id} onClick={event => {
    if (!id || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (keepPlace) keepOpeningPlace(event.currentTarget);
    else history.replaceState(null, "", "#" + id);
  }} />;
}

/** A link that takes the choice along. */
export function ChoiceLink({ href, ...props }: ComponentPropsWithoutRef<"a"> & { href: string }) {
  const { chosen } = useContext(Chosen);
  return <OpeningLink {...props} href={withChoice(href, chosen.map(({ id }) => id))} />;
}

/** The choice as fields of the filter form. */
export function ChoiceFields() {
  return useContext(Chosen).chosen.map(({ id }) => <input key={id} type="hidden" name={choiceName} value={id} />);
}
