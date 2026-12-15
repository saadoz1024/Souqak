import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isProduct, type Product } from "../lib/catalog";

type Result = { key: string; items: Product[] | null; revision: string };
export function useResults(
  query: string,
  initialList: Product[] | undefined,
  revision: string,
) {
  const router = useRouter();
  // Keep the last list mounted in memory when a product opens, for browser Back.
  const [result, setResult] = useState<Result | undefined>(() =>
    initialList ? { key: query, items: initialList, revision } : undefined,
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
          if (active) router.refresh();
          return;
        }
        const { items, count } = await response.json();
        if (
          !Array.isArray(items) ||
          items.length !== count ||
          !items.every(isProduct) ||
          new Set(items.map((item) => item.slug)).size !== count
        )
          throw new Error("Incomplete catalog");
        if (active) setResult({ key: query, items, revision });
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
  }, [query, current, revision, router]);
  return {
    list: current ? result.items : undefined,
    retry: () => setResult(undefined),
  };
}
