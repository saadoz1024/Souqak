import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isProduct, type Product } from "../lib/catalog";
import { selectedSpecs, type SpecFilters } from "../lib/spec-filters";
import { CatalogRecheck } from "./local-catalog";

type Result = {
  key: string;
  items: Product[] | null;
  specs?: SpecFilters;
  revision: string;
};
export function useResults(
  query: string,
  initialList: Product[] | undefined,
  revision: string,
  initialSpecs?: SpecFilters,
) {
  const router = useRouter();
  const recheck = useContext(CatalogRecheck);
  // Keep the last list mounted in memory when a product opens, for browser Back.
  const [result, setResult] = useState<Result | undefined>(() =>
    initialList
      ? { key: query, items: initialList, specs: initialSpecs, revision }
      : undefined,
  );
  const current = result?.key === query && result.revision === revision;
  useEffect(() => {
    if (!query || current) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let active = true;
    async function read() {
      try {
        const response = await fetch("/api/catalog?" + query, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Catalog read failed");
        const latest = response.headers.get("X-Catalog-Revision");
        if (latest && latest !== revision) {
          // Refresh the full projection before showing cards. A filtered
          // response alone cannot supply the detail, facets or basket.
          // An open database catalog may already be newer than the props
          // that a router refresh replaces, so it has to check itself.
          if (active) {
            if (recheck) recheck.again();
            else router.refresh();
          }
          return;
        }
        const { items, count, specs } = await response.json();
        if (
          !Array.isArray(items) ||
          items.length !== count ||
          !items.every(isProduct) ||
          new Set(items.map((item) => item.slug)).size !== count
        )
          throw new Error("Incomplete catalog");
        if (selectedSpecs(new URLSearchParams(query)).length && !specs?.matching)
          throw new Error("Specifications were not applied");
        if (active) setResult({ key: query, items, specs, revision });
      } catch {
        if (active) setResult({ key: query, items: null, revision });
      } finally {
        clearTimeout(timeout);
      }
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, current, revision, router, recheck]);
  return {
    list: current ? result.items : undefined,
    // The last known choices stay on screen, with an unsent draft, while the next list loads.
    specs: result?.specs,
    retry: () => setResult(undefined),
  };
}
