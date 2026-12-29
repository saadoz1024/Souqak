// The storefront's results with the specification filters. Server only.
import type { FilterFacts } from "../option-choice.ts";
import { filterBySpecs, selectedSpecs, type Selection } from "../spec-filters.ts";
import { app } from "./request.ts";

type Snapshot = { query(params: URLSearchParams): Selection };

/** The same public read as GET /api/catalog/filters. Null without a database. */
async function readFacts(): Promise<FilterFacts | null> {
  const open = await app();
  if (!open) return null;
  const { rows } = await open.guest("SELECT souqak.public_filter_facts() AS answer");
  if (!rows[0]?.answer) throw new Error("Filter facts unavailable");
  return rows[0].answer as FilterFacts;
}

/** It throws when a specification is chosen and cannot be checked: unfiltered results must not look filtered. */
export async function publicSelection(snapshot: Snapshot, params: URLSearchParams, read = readFacts): Promise<Selection> {
  const found = snapshot.query(params);
  // One product, or the whole catalog that an open page compares itself with.
  if (!params.size || params.has("product")) return found;
  let facts: FilterFacts | null;
  try {
    facts = await read();
  } catch (error) {
    if (selectedSpecs(params).length) throw error;
    // The other filters still answer correctly, so only the specifications are left out.
    console.error("Specification filters could not be read");
    return found;
  }
  return filterBySpecs(snapshot.query(new URLSearchParams()).items, found.items, facts, params);
}
