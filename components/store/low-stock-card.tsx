"use client";
import { Fragment, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import type { Threshold } from "../../lib/server/supplier-stock";
import { countPieces } from "../../lib/supplier-format";
import { loadUnits, readUnits, saveUnits, thresholdLimit, type StockSide, type ThresholdError, type ThresholdRefusal } from "../../lib/supplier-inventory";

type Said = { kind: "saved" | "removed" } | { kind: "wrong"; why: ThresholdError } | { kind: "refused"; why: ThresholdRefusal };

/** From how many pieces down a product is low, for a supplier and for a vendor. What a person typed stays until it is saved. */
export function LowStockCard({ lang, side, account, store, threshold, mayEdit, css, Shield = Fragment }: {
  lang: Locale;
  side: StockSide;
  /** For whom the page was opened. */
  account: string;
  store: string;
  threshold: Threshold;
  mayEdit: boolean;
  /** The look: card, now, row, save, remove, error, done and closed. */
  css: Readonly<Record<string, string>>;
  /** May take the card away for a while. What was typed outlives it. */
  Shield?: ComponentType<{ children: ReactNode }>;
}) {
  const [saved, setSaved] = useState(threshold);
  // False when the number may have changed and could not be read again.
  const [known, setKnown] = useState(true);
  const [typed, setTyped] = useState(threshold.units === null ? "" : String(threshold.units));
  const [said, say] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false), box = useRef<HTMLInputElement>(null), remover = useRef<HTMLButtonElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  /** The vendor's page takes the card away for a while, and finds the focus again by the id. */
  const named = (id: string) => side === "vendor" ? id : undefined;
  const limit = thresholdLimit.toLocaleString("en-US");

  /** What is saved now. The button that takes the number away goes with it, and only then the focus needs another place. */
  function show(now: Threshold) {
    if (now.units === null && document.activeElement === remover.current) box.current?.focus();
    setSaved(now);
    setKnown(true);
  }
  async function save(units: number | null) {
    if (sending.current) return;
    const sent = typed;
    sending.current = true;
    setBusy(true);
    say(null);
    let answer = await saveUnits(account, store, units, saved.revision, fetch, side);
    // Somebody was faster, or no answer came back: what is saved now decides.
    if (answer === "stale" || answer === "unconfirmed") {
      const now = await loadUnits(account, store, fetch, side);
      if (!now) setKnown(false);
      else {
        show(now);
        if (now.units === units && now.revision !== saved.revision) answer = now;
      }
    }
    sending.current = false;
    setBusy(false);
    if (typeof answer === "string") {
      say({ kind: "refused", why: answer });
    } else {
      const { units: stored } = answer;
      show(answer);
      // Not what was typed since the press.
      setTyped(current => current === sent ? stored === null ? "" : String(stored) : current);
      say({ kind: stored === null ? "removed" : "saved" });
    }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    const units = readUnits(typed);
    if (typeof units === "number") return void save(units);
    say({ kind: "wrong", why: units });
    box.current?.focus();
  }

  const wrong: Record<ThresholdError, string> = {
    empty: t("اكتب عدد القطع.", "Write a number of pieces."),
    not_whole: t("اكتب عددًا صحيحًا بالأرقام فقط، مثل 5.", "Write a whole number in digits only, such as 5."),
    too_small: t("أصغر عدد هو 1. المنتج الذي بلغ 0 يظهر دائمًا على أنه نفد.", "The smallest number is 1. A product at 0 is always shown as out of stock."),
    too_large: t(`أكبر عدد هو ${limit}.`, `The largest number is ${limit}.`),
  };
  const refused: Record<ThresholdRefusal, string> = {
    denied: t("لم تعد لديك صلاحية لتغيير هذا العدد. اطلبها من مالك المتجر. لم يُحفظ شيء.", "You no longer have the right to change this number. Ask the store's owner for it. Nothing was saved."),
    stale: !known ? t("تغيّر العدد المحفوظ قبل أن تحفظ، ولم يُحفظ ما كتبته. لم نتمكن من قراءة العدد المحفوظ الآن. تحقق من اتصالك ثم احفظ مرة أخرى.", "The saved number changed before you saved, and yours was not saved. The number saved now could not be read. Check your connection, then save again.")
      : t("تغيّر العدد المحفوظ قبل أن تحفظ، ولم يُحفظ ما كتبته. العدد المحفوظ الآن ظاهر أعلاه. احفظ مرة أخرى لتستبدله.", "The saved number changed before you saved, and yours was not saved. The number saved now is shown above. Save again to replace it."),
    invalid: t("لم يُقبل هذا العدد، ولم يُحفظ شيء.", "This number was not accepted, and nothing was saved."),
    unconfirmed: t("لم يصلنا رد، ولا نعرف إن حُفظ العدد. تحقق من اتصالك ثم احفظ مرة أخرى.", "No answer came back, so we do not know whether the number was saved. Check your connection, then save again."),
    // The vendor's page loads again under the new session, and what was typed goes with it.
    signed_out: side === "vendor" ? t("انتهت جلستك، ولم يُحفظ شيء. سجّل الدخول، ثم اكتب العدد من جديد واحفظه.", "Your session ended, and nothing was saved. Sign in, then write the number again and save it.")
      : t("انتهت جلستك، ولم يُحفظ شيء. سجّل الدخول في نافذة أخرى ثم احفظ مرة أخرى. ما كتبته باقٍ هنا.", "Your session ended, and nothing was saved. Sign in in another window, then save again. What you wrote stays here."),
    other_account: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح، ولم يُحفظ شيء.", "Another account is signed in on this browser now. Nothing was saved."),
    failed: t("لم يُحفظ العدد. حاول مرة أخرى بعد قليل.", "The number was not saved. Try again in a moment."),
  };
  const now = !known ? t("لا نعرف العدد المحفوظ الآن.", "We do not know which number is saved now.")
    : saved.units === null ? t("لا يوجد عدد محفوظ، لذلك لا يظهر أي منتج كمخزون منخفض.", "No number is saved, so no product is shown as low.")
    : saved.units === 1 ? t("المحفوظ الآن: يظهر المنتج كمخزون منخفض عندما تبقى قطعة واحدة.", "Saved now: a product is shown as low when 1 piece is left.")
    : t(`المحفوظ الآن: يظهر المنتج كمخزون منخفض عندما يكون عدد القطع المتبقية من 1 إلى ${saved.units.toLocaleString("en-US")}.`, `Saved now: a product is shown as low when 1 to ${countPieces(saved.units, lang)} are left.`);

  return (
    <Shield>
      <section className={css.card} aria-labelledby="low-title">
        <h2 id="low-title">{t("المخزون المنخفض", "Low stock")}</h2>
        <p className={css.now} id="low-now" data-units={known ? saved.units ?? "none" : "unknown"}>{now}</p>
        {mayEdit ? (
          <form onSubmit={submit} noValidate aria-busy={busy}>
            <label htmlFor="low-units">{t("يُعد المخزون منخفضًا عند هذا العدد من القطع أو أقل", "Stock is low at this many pieces or fewer")}</label>
            <div className={css.row}>
              <input ref={box} id="low-units" name="units" type="text" inputMode="numeric" autoComplete="off" maxLength={20} value={typed}
                onChange={event => { setTyped(event.target.value); if (said) say(null); }}
                aria-invalid={said?.kind === "wrong" || undefined} aria-describedby={said?.kind === "wrong" ? "low-now low-wrong" : "low-now"} />
              <button type="submit" id={named("low-save")} className={css.save} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ العدد", "Save number")}</button>
              {saved.units !== null && <button ref={remover} type="button" id={named("low-remove")} className={css.remove} aria-disabled={busy || undefined} onClick={() => void save(null)}>{t("إيقاف تمييز المخزون المنخفض", "Stop marking low stock")}</button>}
            </div>
            <div role="alert">
              {said?.kind === "wrong" && <p className={css.error} id="low-wrong">{wrong[said.why]}</p>}
              {said?.kind === "refused" && <p className={css.error}>{refused[said.why]}
                {said.why === "signed_out" && <> <a href="/sign-in" target="_blank" rel="noopener">{t("تسجيل الدخول", "Sign in")}</a></>}
                {said.why === "other_account" && <> <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{t("حمّل الصفحة من جديد", "Load the page again")}</a></>}</p>}
            </div>
            <p role="status" className={css.done}>{said?.kind === "saved" ? t("حُفظ العدد.", "The number is saved.") : said?.kind === "removed" ? t("لن يظهر أي منتج كمخزون منخفض.", "No product is marked as low any more.") : ""}</p>
          </form>
        ) : <p className={css.closed}>{t("يمكنك رؤية هذا الإعداد دون تغييره. اطلب صلاحية تعديل المخزون من مالك المتجر.", "You can see this setting but not change it. Ask the store's owner for the right to change stock.")}</p>}
      </section>
    </Shield>
  );
}
