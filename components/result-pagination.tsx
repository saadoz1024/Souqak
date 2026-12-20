import type { MouseEvent } from "react";
import type { Locale } from "../lib/catalog";
import { resultPageHref } from "../lib/result-pagination";
import styles from "./result-pagination.module.css";

export function ResultPagination({
  lang,
  params,
  page,
  pageCount,
  first,
  last,
  total,
  onPage,
}: {
  lang: Locale;
  params: URLSearchParams;
  page: number;
  pageCount: number;
  first: number;
  last: number;
  total: number;
  onPage: (href: string) => void;
}) {
  const ar = lang === "ar";
  const number = new Intl.NumberFormat(ar ? "ar-SA" : "en");
  const range = (
    <span id="result-page-range" role="status">
      {ar ? "عرض " : "Showing "}
      <bdi>{number.format(first)}–{number.format(last)}</bdi>
      {ar ? " من " : " of "}
      <bdi>{number.format(total)}</bdi>
    </span>
  );

  function control(label: string, id: string, destination: number) {
    if (destination < 1 || destination > pageCount) {
      return <button className="outline" type="button" disabled>{label}</button>;
    }
    const href = resultPageHref(params, destination);
    function follow(event: MouseEvent<HTMLAnchorElement>) {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      onPage(href);
    }
    return <a className="outline" id={id} href={href} onClick={follow}>{label}</a>;
  }

  return (
    <footer className={styles.pagination}>
      {range}
      {pageCount > 1 && (
        <nav aria-label={ar ? "صفحات النتائج" : "Result pages"} className={styles.controls}>
          {control(ar ? "السابق" : "Previous", "result-page-previous", page - 1)}
          <span aria-current="page">
            {ar ? "صفحة " : "Page "}<bdi>{number.format(page)}</bdi>
            {ar ? " من " : " of "}<bdi>{number.format(pageCount)}</bdi>
          </span>
          {control(ar ? "التالي" : "Next", "result-page-next", page + 1)}
        </nav>
      )}
    </footer>
  );
}
