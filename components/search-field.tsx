import { useRef, useState, type RefObject } from "react";
import { Search, X } from "lucide-react";
import type { Locale } from "../lib/catalog";

export function SearchField({
  applied,
  lang,
  main,
}: {
  applied: string;
  lang: Locale;
  main: RefObject<HTMLElement | null>;
}) {
  const ar = lang === "ar";
  const [draft, setDraft] = useState(applied);
  const field = useRef<HTMLInputElement>(null);

  return (
    <div className="searchEntry">
      <button
        type="submit"
        id="catalog-submit"
        className="searchSubmit"
        data-testid="search-submit"
        aria-label={ar ? "ابحث" : "Search"}
      >
        <Search size={21} aria-hidden="true" />
      </button>
      <input
        ref={field}
        id="catalog-search"
        dir="auto"
        name="q"
        type="search"
        data-testid="search"
        aria-label={ar ? "البحث" : "Search products"}
        placeholder={
          ar
            ? "ابحث عن منتج أو علامة تجارية هنا"
            : "Search for a product or brand"
        }
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          const heading = main.current?.querySelector<HTMLElement>(
            ".emptySearch #results-title",
          );
          if (!heading) return;
          event.preventDefault();
          setDraft(applied);
          heading.focus();
        }}
      />
      {draft.length > 0 && (
        <button
          type="button"
          className="searchClear"
          data-testid="search-clear"
          aria-label={ar ? "مسح البحث" : "Clear search"}
          aria-controls="catalog-search"
          onClick={() => {
            field.current?.focus();
            setDraft("");
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
