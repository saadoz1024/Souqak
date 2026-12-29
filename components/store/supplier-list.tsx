"use client";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, startTransition, useOptimistic, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { pageNumbers } from "../../lib/search-pagination";
import { pageSizes } from "../../lib/supplier-format";
import { moved } from "./question";
import shared from "./products.module.css";

// What the supplier's lists share: the address decides what is shown, and a change of it is tried before it is made.
type Address = { search: string; page: string; size: string };

/** Next opens the browser's own error page when a list cannot be fetched, so the way there is tried first. */
const reachable = () => fetch("/design/logo.svg", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(8000) }).then(({ ok }) => ok, () => false);

/** `typed` names the fields that a person writes in. They share one pause, so that two of them changed quickly both count. */
export function useList<A extends Address, F extends keyof A & string = "search">({ lang, address, list, page, rows, href, read, say, typed = ["search"] as unknown as readonly F[] }: {
  lang: Locale; address: A;
  /** The answer that is shown, a new one each time, with its page and its rows as one word. */
  list: unknown; page: number; rows: string;
  href: (address: A, change: Partial<A>) => string;
  read: (params: URLSearchParams) => A;
  say: (lines: string[]) => void;
  typed?: readonly F[];
}) {
  const written = (from: A) => Object.fromEntries(typed.map(name => [name, from[name]])) as unknown as Record<F, string>;
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [chosen, choose] = useOptimistic(address);
  const [words, setWords] = useState(() => written(address));
  const sent = useRef(words), timer = useRef<ReturnType<typeof setTimeout>>(undefined), turn = useRef(0);
  const panel = useRef<HTMLElement>(null), drawn = useRef(rows);

  useEffect(() => {
    const now = written(address);
    if (typed.every(name => now[name] === sent.current[name])) return;
    sent.current = now;
    setWords(now);
  }, [address]);
  useEffect(() => {
    // Back, Forward or leaving the page wins over a choice that is still on its way.
    const stop = () => { clearTimeout(timer.current); turn.current++; };
    const back = () => { stop(); sent.current = written(read(new URLSearchParams(location.search))); setWords(sent.current); };
    addEventListener("popstate", back);
    return () => { removeEventListener("popstate", back); stop(); };
  }, []);
  // Rights, the session or the rows may have changed while the person was away. The server decides again what this page shows.
  useEffect(() => {
    let asking = false;
    async function returned() {
      if (asking) return;
      asking = true;
      if (await reachable()) startTransition(() => router.refresh());
      asking = false;
    }
    const kept = (event: PageTransitionEvent) => { if (event.persisted) void returned(); };
    addEventListener("focus", returned);
    addEventListener("pageshow", kept);
    return () => { removeEventListener("focus", returned); removeEventListener("pageshow", kept); };
  }, []);
  // The last page may be gone, and the server showed the one before.
  useEffect(() => {
    if (!waiting && address.page !== String(page)) router.replace(href(address, { page: String(page) } as Partial<A>), { scroll: false });
  }, [list, waiting]);
  // Another row may lie under the pointer now: the second press of a double click must not open that one.
  useLayoutEffect(() => {
    if (drawn.current !== rows) moved(panel.current);
    drawn.current = rows;
  }, [rows]);

  /** Every change but one of the page number itself starts again at page 1. `then` runs once the way is open. */
  function go(change: Partial<A>, replace = false, then?: () => void) {
    clearTimeout(timer.current);
    const texts = Object.fromEntries(typed.map(name => [name, words[name].trim()])), wish = { ...chosen, ...texts, page: "1", ...change };
    // As the server will read it: half a date, for one, is no choice yet.
    const next = read(new URL(href(wish, { page: wish.page } as Partial<A>), location.origin).searchParams), mine = ++turn.current;
    // Now and not after the wait: what is said meanwhile has to stay.
    say([]);
    start(async () => {
      choose(next);
      const way = await reachable();
      if (mine !== turn.current) return;
      if (!way) return say([lang === "ar" ? "تعذّر الوصول إلى سوقك. تحقق من اتصالك ثم حاول مرة أخرى." : "Souqak cannot be reached. Check your connection, then try again."]);
      sent.current = written(next);
      then?.();
      // After an await React needs to be told again that this belongs to the transition.
      start(() => router[replace ? "replace" : "push"](href(next, { page: next.page } as Partial<A>), { scroll: false }));
    });
  }
  function type(name: F, value: string) {
    setWords(now => ({ ...now, [name]: value }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ [name]: value.trim() } as Partial<A>, true), 400);
  }
  /** Takes away everything written, together with `change`. */
  function clear(change: Partial<A>) {
    const none = Object.fromEntries(typed.map(name => [name, ""])) as Record<F, string>;
    setWords(none);
    go({ ...none, ...change });
  }
  return { router, waiting, chosen, words, clear, panel, go, type };
}

/** "Showing 1 to 10 of 24", the page numbers and how many stand on a page. `to` is the address of a page. */
export function Pager({ lang, page, size, total, shown, chosen, to, go }: {
  lang: Locale; page: number; size: number; total: number; shown: number; chosen: string;
  to: (page: string) => string; go: (change: { page?: string; size?: string }) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const pages = Math.max(1, Math.ceil(total / size)), first = (page - 1) * size;
  const link = (n: number) => ({ href: to(String(n)), scroll: false, onNavigate: (event: { preventDefault: () => void }) => { event.preventDefault(); go({ page: String(n) }); } });
  const step = (n: number, children: React.ReactNode) => n < 1 || n > pages ? <a className={shared.step} role="link" aria-disabled="true">{children}</a>
    : <Link className={shared.step} {...link(n)}>{children}</Link>;
  const [Before, After] = lang === "ar" ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  return (
    <div className={shared.pager}>
      <p role="status">{total ? t(`عرض ${first + 1} إلى ${first + shown} من ${total} نتيجة`, `Showing ${first + 1} to ${first + shown} of ${total} results`) : t("0 نتيجة", "0 results")}</p>
      {pages > 1 && (
        <nav aria-label={t("الصفحات", "Pages")}>
          {step(page - 1, <><Before size={16} aria-hidden="true" /><span>{t("السابق", "Previous")}</span></>)}
          {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">....</span>
            : <Link key={n} className={shared.num} {...link(n)} aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</Link>)}
          {step(page + 1, <><span>{t("التالي", "Next")}</span><After size={16} aria-hidden="true" /></>)}
        </nav>
      )}
      <div className={shared.size}><span id="size-label">{t("عرض", "Show")}</span>
        <span className={shared.pick}><select aria-labelledby="size-label" value={chosen} onChange={event => go({ size: event.target.value })}>
          {pageSizes.map(n => <option key={n}>{n}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span></div>
    </div>
  );
}
