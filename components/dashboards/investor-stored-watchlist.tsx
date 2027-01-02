"use client";

import { useEffect, useRef, useState } from "react";
import type { Watchlist } from "../../lib/server/lists";
import { Choice } from "../choice";
import shared from "../store/products.module.css";
import styles from "./investor-stored-watchlist.module.css";

export type StoredWatchlistScope = { accountId: string; business: string };
type View = Watchlist | "loading" | "denied" | "failed";
type Feedback = "saved" | "removed" | "missing" | "failed";

const refused = (status: number) => [401, 403, 409].includes(status);

export function InvestorStoredWatchlist({ lang, scope }: { lang: "ar" | "en"; scope: StoredWatchlistScope }) {
  const [view, setView] = useState<View>("loading");
  const [revision, refresh] = useState(0);
  const [page, setPage] = useState(1);
  const [selected, select] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const lastAccess = useRef<number | "denied" | undefined>(undefined);
  const title = useRef<HTMLHeadingElement>(null);
  const endpoint = "/api/local-investor/stored-watchlist/" + encodeURIComponent(scope.business);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    const returned = () => {
      if (document.visibilityState === "visible") refresh(current => current + 1);
    };
    window.addEventListener("focus", returned);
    document.addEventListener("visibilitychange", returned);
    return () => {
      window.removeEventListener("focus", returned);
      document.removeEventListener("visibilitychange", returned);
    };
  }, []);

  useEffect(() => {
    const read = new AbortController();
    setView("loading");
    async function load() {
      try {
        const response = await fetch(endpoint + "?page=" + page + "&size=20", {
          headers: { "X-Souqak-Account": scope.accountId }, cache: "no-store", signal: read.signal,
        });
        const next = response.ok ? (await response.json()).result as Watchlist
          : refused(response.status) || response.status === 404 ? "denied" : "failed";
        if (read.signal.aborted) return;
        if (next !== "failed") {
          const access = next === "denied" ? next : next.hidden;
          if (lastAccess.current !== undefined && lastAccess.current !== access) {
            setFeedback(current => current === "saved" || current === "removed" ? undefined : current);
          }
          lastAccess.current = access;
        }
        setView(next);
      } catch {
        if (!read.signal.aborted) setView("failed");
      }
    }
    void load();
    return () => read.abort();
  }, [endpoint, page, revision, scope.accountId]);

  async function change(store: string, watched: boolean) {
    if (pending || !store) return;
    setPending(true);
    setFeedback(undefined);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Souqak-Account": scope.accountId },
        body: JSON.stringify({ store, watched }),
      });
      if (response.ok) {
        setFeedback(watched ? "saved" : "removed");
        title.current?.focus();
        if (watched) {
          select("");
          setPage(1);
        }
      } else if (!refused(response.status)) {
        setFeedback(response.status === 404 ? "missing" : "failed");
      }
    } catch {
      setFeedback("failed");
    } finally {
      setPending(false);
      refresh(current => current + 1);
    }
  }

  const list = typeof view === "object" ? view : null;
  const choice = list?.choices.some(store => store.store === selected) ? selected : "";
  const message = feedback && {
    saved: t("تمت إضافة المتجر.", "Store added."),
    removed: t("تمت إزالة المتجر.", "Store removed."),
    missing: t("لم يعد هذا المتجر متاحًا للمتابعة.", "This store is no longer available to watch."),
    failed: t("تعذّر تأكيد التغيير. راجع القائمة ثم أعد المحاولة.", "The change could not be confirmed. Check the list and try again."),
  }[feedback];

  return <section className={styles.watchlist} aria-labelledby="stored-watchlist" aria-busy={pending || view === "loading"}>
    <div className={styles.heading}>
      <h2 id="stored-watchlist" ref={title} tabIndex={-1}>{t("قائمة المتابعة", "Watchlist")}</h2>
      {list && <form className={shared.add} onSubmit={event => {
        event.preventDefault();
        void change(choice, true);
      }}>
        <div className={styles.field}>
          <span id="watchlist-store">{t("المتجر", "Store")}</span>
          <Choice aria-labelledby="watchlist-store" className={styles.chooser} value={choice}
            disabled={pending || !list.choices.length} onChange={event => select(event.target.value)}
            filter={{ label: t("ابحث عن متجر", "Search stores"),
              initial: t("اختر متجرًا", "Choose a store"), empty: t("لا توجد نتائج.", "No matches."),
              popupLabel: t("اختر متجرًا", "Choose a store") }}>
            <option value="" disabled>{list.choices.length ? t("اختر متجرًا", "Choose a store") : t("لا توجد متاجر متاحة", "No stores available")}</option>
            {list.choices.map(store => <option key={store.store} value={store.store}>{store.name}</option>)}
          </Choice>
        </div>
        <button type="submit" disabled={pending || !choice}>{t("أضف متجرًا", "Add store")}</button>
      </form>}
    </div>
    {view === "loading" && <p role="status">{t("جارٍ تحميل قائمة المتابعة…", "Loading watchlist…")}</p>}
    {view === "denied" && <p role="status">{t("لا يمكنك عرض قائمة المتابعة.", "You can’t view this watchlist.")}</p>}
    {view === "failed" && <div role="alert">
      <p>{t("تعذّر تحميل قائمة المتابعة.", "Couldn’t load the watchlist.")}</p>
      <button type="button" onClick={() => refresh(current => current + 1)}>{t("إعادة المحاولة", "Try again")}</button>
    </div>}
    {list && (list.items.length ? <table>
      <thead><tr><th scope="col">{t("المتجر", "Store")}</th><th scope="col">{t("الإجراء", "Action")}</th></tr></thead>
      <tbody>{list.items.map(store => <tr key={store.store}>
        <th scope="row"><bdi>{store.name ?? t("متجر محفوظ", "Saved store")}</bdi></th>
        <td><button type="button" disabled={pending}
          aria-label={store.name ? t("إزالة " + store.name, "Remove " + store.name) : undefined}
          onClick={() => void change(store.store, false)}>{t("إزالة", "Remove")}</button></td>
      </tr>)}</tbody>
    </table> : <p>{t("لا توجد متاجر في هذه الصفحة.", "There are no stores on this page.")}</p>)}
    {list && (page > 1 || page * list.size < list.total) && <nav aria-label={t("صفحات قائمة المتابعة", "Watchlist pages")}>
      <button type="button" disabled={pending || page === 1} onClick={() => setPage(page - 1)}>{t("السابق", "Previous")}</button>
      <button type="button" disabled={pending || page * list.size >= list.total} onClick={() => setPage(page + 1)}>{t("التالي", "Next")}</button>
    </nav>}
    {!!list?.hidden && <p role="status">{t("لم يعد متجر واحد أو أكثر من المتاجر المحفوظة متاحًا، لذا أخفيناه من القائمة.",
      "One or more saved stores are no longer available and have been hidden.")}</p>}
    {message && view !== "denied" && <p role="status">{message}</p>}
  </section>;
}
