"use client";

import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { call } from "../../lib/vendor-documents";
import { openQuestion } from "./question";
import css from "./vendor-start.module.css";

/** Opens the store for shoppers. There is no closing it again on this page, so it asks first. */
export function OpenStore({ lang, store, account }: { lang: Locale; store: string; account: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null), working = useRef(false);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState("");
  async function open() {
    if (working.current) return;
    working.current = true;
    dialog.current?.close();
    setBusy(true);
    setTrouble("");
    // Opening an open store changes nothing, so after a broken connection the same press is safe.
    const answer = await call<unknown>(fetch, account, "/api/vendor/opening/" + store, "POST", { action: "open" });
    if (answer.ok) return window.location.reload();
    if (answer.code === "signed_out") return window.location.assign("/sign-in?next=" + encodeURIComponent("/vendor/start?store=" + store));
    setTrouble(answer.code === "not_ready" ? t("تغيّر شيء في متجرك وصارت خطوة ناقصة. حدّث الصفحة لتراها.", "Something in your store changed and a step is missing. Reload the page to see it.")
      : answer.code === "denied" ? t("ليس لديك إذن لفتح المتجر.", "You do not have permission to open the store.")
        : answer.code === "other_account" ? t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.")
          : t("لم نستطع التأكد من فتح المتجر. حاول مرة أخرى.", "We could not confirm that the store is open. Try again."));
    setBusy(false);
    working.current = false;
  }
  return <>
    <button type="button" className={`${css.button} ${css.main} ${css.wide}`} aria-disabled={busy || undefined} onClick={() => { if (!working.current) openQuestion(dialog.current!); }}>{busy ? t("جارٍ الفتح…", "Opening…") : t("افتح المتجر", "Open the store")}</button>
    {trouble && <p className={css.wrong} role="alert">{trouble}</p>}
    <dialog ref={dialog} className={css.ask} aria-labelledby="open-title" aria-describedby="open-text">
      <h2 id="open-title">{t("تفتح متجرك الآن؟", "Open your store now?")}</h2>
      <p id="open-text">{t("يراه المتسوقون ويشترون منه. لا يمكنك إغلاقه من هنا بعد ذلك.", "Shoppers will see it and buy from it. You cannot close it again here.")}</p>
      <button type="button" className={`${css.button} ${css.main} ${css.wide}`} onClick={() => void open()}>{t("نعم، افتح المتجر", "Yes, open the store")}</button>
      <button type="button" className={`${css.button} ${css.quiet} ${css.wide}`} data-safe onClick={() => dialog.current?.close()}>{t("ليس الآن", "Not now")}</button>
    </dialog>
  </>;
}
