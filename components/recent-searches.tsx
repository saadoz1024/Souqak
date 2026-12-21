import { Search } from "lucide-react";
import type { Locale } from "../lib/catalog";
import styles from "./recent-searches.module.css";

export const recentSearchesId = "catalog-recent-searches";

export function recentSearchesLabel(lang: Locale) {
  return lang === "ar" ? "عمليات البحث الأخيرة" : "Recent searches";
}

export function RecentSearches({
  lang,
  terms,
  onChoose,
  onClear,
}: {
  lang: Locale;
  terms: readonly string[];
  onChoose: (term: string) => void;
  onClear: () => void;
}) {
  const ar = lang === "ar";
  return (
    <section
      id={recentSearchesId}
      className={styles.panel}
      aria-labelledby="catalog-recent-title"
    >
      <h2 id="catalog-recent-title" className={styles.title}>
        {recentSearchesLabel(lang)}
      </h2>
      {terms.length ? (
        <>
          <ul className={styles.rows}>
            {terms.map((term) => (
              <li key={term}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => onChoose(term)}
                >
                  <Search size={17} aria-hidden="true" />
                  <bdi>{term}</bdi>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.clear} onClick={onClear}>
            {ar ? "مسح عمليات البحث الأخيرة" : "Clear recent searches"}
          </button>
        </>
      ) : (
        <p className={styles.empty} role="status">
          {ar ? "لا توجد عمليات بحث أخيرة." : "No recent searches yet."}
        </p>
      )}
    </section>
  );
}
