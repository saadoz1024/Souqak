import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { History, Search, X } from "lucide-react";
import { isProduct, type Locale, type Product } from "../lib/catalog";
import { filterProducts } from "../lib/filters";
import {
  createRecentSearches,
  emptyRecentSearches,
} from "../lib/recent-searches";
import {
  RecentSearches,
  recentSearchesId,
  recentSearchesLabel,
} from "./recent-searches";
import recentStyles from "./recent-searches.module.css";
import styles from "./search-suggestions.module.css";

// Search forms remount when the URL changes within the same document.
const recent = createRecentSearches();

function suggestions(data: unknown, query: URLSearchParams): Product[] {
  if (
    !data ||
    typeof data !== "object" ||
    !("items" in data) ||
    !("count" in data)
  )
    return [];
  const { items, count } = data;
  if (
    !Array.isArray(items) ||
    count !== items.length ||
    !items.every(
      (item) =>
        isProduct(item) && !("published" in item) && !("activeStore" in item),
    ) ||
    new Set(items.map((item) => item.slug)).size !== count
  )
    return [];
  return filterProducts(items, query).slice(0, 5);
}

function step(index: number, count: number, delta: number) {
  return index < 0
    ? delta > 0
      ? 0
      : count - 1
    : (index + delta + count) % count;
}

type SuggestionRequest = { query: string; revision: string; discount: string };

export function SearchField({
  applied,
  discount,
  lang,
  main,
  revision,
}: {
  applied: string;
  discount: string;
  lang: Locale;
  main: RefObject<HTMLElement | null>;
  revision: string;
}) {
  const ar = lang === "ar";
  const [draft, setDraft] = useState(applied);
  const lastQuery = useRef(applied);
  const field = useRef<HTMLInputElement>(null);
  const recentTrigger = useRef<HTMLButtonElement>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const recentTerms = useSyncExternalStore(
    recent.subscribe,
    recent.getSnapshot,
    emptyRecentSearches,
  );
  const [request, setRequest] = useState<SuggestionRequest>();
  const [matches, setMatches] = useState<{ request: SuggestionRequest; items: Product[] }>();
  const current = request?.revision === revision && request.discount === discount;
  const items = current && matches?.request === request ? matches.items : [];
  const [active, setActive] = useState(-1);
  const open = items.length > 0;
  const list = useRef<HTMLUListElement>(null);
  const dismiss = useCallback(() => {
    setRequest(undefined);
    setActive(-1);
    setMatches(undefined);
  }, []);

  useEffect(() => {
    if (request && !current) dismiss();
  }, [request, current, dismiss]);

  useLayoutEffect(() => {
    const input = field.current;
    const form = input?.form;
    const category = form?.elements.namedItem("category");

    function close() {
      dismiss();
      setRecentOpen(false);
    }
    function submit() {
      if (input) {
        // Back can arrive before the router commits the submitted query.
        lastQuery.current = input.value;
        recent.record(input.value);
      }
      close();
    }
    function restoreQuery(fromAnotherDocument: boolean) {
      const query = new URLSearchParams(location.search).get("q") ?? "";
      // Sort and discount history can keep the same applied query and draft.
      if (!fromAnotherDocument && query === lastQuery.current) return;
      lastQuery.current = query;
      setDraft(query);
      close();
    }
    function traverse() {
      restoreQuery(false);
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) restoreQuery(true);
    }
    function hide() {
      if (document.hidden) close();
    }
    function leave() {
      recent.clear();
      close();
    }

    if (category instanceof Element)
      category.addEventListener("change", close);
    form?.addEventListener("submit", submit);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("popstate", traverse);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    return () => {
      if (category instanceof Element)
        category.removeEventListener("change", close);
      form?.removeEventListener("submit", submit);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("popstate", traverse);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
    };
  }, [dismiss]);

  useEffect(() => {
    if (!request || !current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch("/api/catalog?" + request.query, {
          signal,
          cache: "no-store",
        });
        const latest = response.headers.get("X-Catalog-Revision");
        if (!response.ok || request.revision !== latest) return;
        const rows = suggestions(
          await response.json(),
          new URLSearchParams(request.query),
        );
        if (
          !signal.aborted &&
          !document.hidden &&
          field.current === document.activeElement
        )
          setMatches({ request, items: rows });
      } catch {
        // Suggestions are optional. Keep the draft and normal search usable.
      } finally {
        window.clearTimeout(timeout);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, current]);

  useEffect(() => {
    if (active >= 0)
      list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function edit(input: HTMLInputElement, composing: boolean) {
    const text = input.value;
    setDraft(text);
    dismiss();
    if (composing || !text.trim() || !input.form || document.hidden) return;
    const query = new URLSearchParams({ q: text.trim() });
    const form = new FormData(input.form);
    for (const key of [
      "category",
      "min",
      "max",
      "brand",
      "store",
      "rating",
      "discount",
      "sort",
    ]) {
      const value = form.get(key);
      if (typeof value === "string" && value) query.set(key, value);
    }
    for (const value of form.getAll("spec"))
      if (typeof value === "string" && value) query.append("spec", value);
    setRequest({ query: query.toString(), revision, discount });
  }

  function submitTerm(term: string) {
    const input = field.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    // Submit through the existing form after its controlled input has updated.
    flushSync(() => {
      setDraft(term);
      setRecentOpen(false);
      dismiss();
    });
    input.form?.requestSubmit();
  }

  return (
    <div
      className={"searchEntry " + styles.entry}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setRecentOpen(false);
      }}
      onKeyDownCapture={(event) => {
        if (
          !recentOpen ||
          event.key !== "Escape" ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        setRecentOpen(false);
        recentTrigger.current?.focus({ preventScroll: true });
      }}
    >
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
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? "catalog-suggestions" : undefined}
        aria-activedescendant={
          items[active] ? "catalog-option-" + active : undefined
        }
        data-testid="search"
        aria-label={ar ? "البحث" : "Search products"}
        placeholder={ar ? "ابحث عن منتج أو علامة" : "Search items or brands"}
        value={draft}
        onChange={(event) =>
          edit(
            event.currentTarget,
            (event.nativeEvent as InputEvent).isComposing,
          )
        }
        onCompositionStart={dismiss}
        onCompositionEnd={(event) => edit(event.currentTarget, false)}
        onFocus={() => setRecentOpen(false)}
        onBlur={dismiss}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setActive(
              step(active, items.length, event.key === "ArrowDown" ? 1 : -1),
            );
            return;
          }
          if (event.key === "Enter" && items[active]) {
            event.preventDefault();
            submitTerm(items[active].name[lang]);
            return;
          }
          if (event.key !== "Escape") return;
          dismiss();
          if (open) event.preventDefault();
          if (items[active]) return;
          const heading = main.current?.querySelector<HTMLElement>(
            ".emptySearch #results-title",
          );
          if (!heading) return;
          event.preventDefault();
          setDraft(new URLSearchParams(location.search).get("q") ?? "");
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
            dismiss();
            field.current?.focus();
            setDraft("");
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
      <button
        ref={recentTrigger}
        type="button"
        className={recentStyles.trigger}
        aria-label={recentSearchesLabel(lang)}
        aria-expanded={recentOpen}
        aria-controls={recentOpen ? recentSearchesId : undefined}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          dismiss();
          setRecentOpen(!recentOpen);
        }}
      >
        <History size={19} aria-hidden="true" />
      </button>
      {recentOpen && (
        <RecentSearches
          lang={lang}
          terms={recentTerms}
          onChoose={submitTerm}
          onClear={() => {
            recentTrigger.current?.focus({ preventScroll: true });
            recent.clear();
          }}
        />
      )}
      {open && (
        <ul
          ref={list}
          className={styles.list}
          role="listbox"
          id="catalog-suggestions"
          aria-label={ar ? "اقتراحات البحث" : "Search suggestions"}
          onMouseDown={(event) => event.preventDefault()}
        >
          {items.map((item, index) => (
            <li
              key={item.slug}
              role="option"
              id={"catalog-option-" + index}
              aria-selected={index === active}
              onClick={() => submitTerm(item.name[lang])}
            >
              <Search size={17} aria-hidden="true" />
              <bdi>{item.name[lang]}</bdi>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
