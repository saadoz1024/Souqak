// Unsaved work of the website editor, kept in this browser so that a reload, a closed tab or a crash does not lose it.
// A copy belongs to one account and one store and holds the page itself, nothing else. Every open editor writes copies of its own, so two
// tabs never write over each other. A lock that lives as long as its page tells whether a copy still belongs to an open one.
import type { SitePage } from "./site-blocks.ts";

const prefix = "souqak.unsaved/", ended = "souqak.unsaved-end", week = 7 * 86_400_000;
/** `base`: the draft on the server that this work started from. */
export type Unsaved = { key: string; tab: string; at: number; base: string; page: SitePage };

/** `kinds`: the blocks that the editor knows. Another one would stop it. They come from the editor, because signing out uses this file too. */
const isPage = (page: unknown, kinds: object): page is SitePage => {
  const known = (list: unknown): boolean => Array.isArray(list) && list.every(one => {
    const { type, props } = (one ?? {}) as { type?: string; props?: Record<string, unknown> };
    return typeof type === "string" && Object.hasOwn(kinds, type) && typeof props?.id === "string"
      && ["first", "second", "items"].every(name => props[name] == null || known(props[name]));
  });
  return !!(page as SitePage | null)?.root?.props && known((page as SitePage).content);
};

function read(key: string, kinds: object): Unsaved | null {
  try {
    const { tab, at, base, page } = JSON.parse(localStorage.getItem(key)!);
    return typeof tab === "string" && typeof at === "number" && typeof base === "string" && isPage(page, kinds) ? { key, tab, at, base, page } : null;
  } catch {
    return null;
  }
}
const keys = () => Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at)!).filter(key => key.startsWith(prefix));

/** False when the browser keeps nothing: switched off, or full. */
export function keepUnsaved(key: string, one: Omit<Unsaved, "key">): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ tab: one.tab, at: one.at, base: one.base, page: one.page }));
    return true;
  } catch {
    // An older copy under this name would pass for the newest work.
    dropUnsaved(key);
    return false;
  }
}
export function dropUnsaved(key: string) {
  try { localStorage.removeItem(key); } catch { /* Then nothing was kept either. */ }
}
export const unsavedKey = (account: string, store: string) => `${prefix}${account}/${store}/${crypto.randomUUID()}`;

/** Copies older than seven days, of everybody. */
export function dropOldUnsaved(now = Date.now()) {
  try {
    for (const key of keys()) {
      const at = Number(/"at":(\d+)/.exec(localStorage.getItem(key) ?? "")?.[1] ?? 0);
      if (Math.abs(now - at) > week) localStorage.removeItem(key);
    }
  } catch { /* Nothing is kept. */ }
}

/** The newest first. `open`: the pages that are open now; their work is not lost and not offered. */
export function unsavedOf(account: string, store: string, kinds: object, open: (tab: string) => boolean): Unsaved[] {
  dropOldUnsaved();
  try {
    return keys().filter(key => key.startsWith(`${prefix}${account}/${store}/`)).flatMap(key => read(key, kinds) ?? []).filter(({ tab }) => !open(tab)).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

/** Signing out takes every copy out of this browser. Editors that are still open hear it and keep none until the next save. */
export function forgetUnsaved() {
  try {
    localStorage.setItem(ended, String(Date.now()));
    localStorage.removeItem(ended);
  } catch { /* A full storage can still be emptied. */ }
  try { for (const key of keys()) localStorage.removeItem(key); } catch { /* Nothing is kept. */ }
}
export function whenForgotten(then: () => void): () => void {
  const hear = (event: StorageEvent) => { if (event.key === ended || event.key === null) then(); };
  addEventListener("storage", hear);
  return () => removeEventListener("storage", hear);
}

const lock = (tab: string) => "souqak.unsaved-tab/" + tab;
/** Says that this page is open, until the answer is called or the page is gone, by a crash too. */
export function holdTab(tab: string): () => void {
  let end = () => {};
  const until = new Promise<void>(done => { end = done; });
  void navigator.locks?.request(lock(tab), () => until).catch(() => {});
  return end;
}
export async function openTabs(): Promise<(tab: string) => boolean> {
  const held = await navigator.locks?.query().then(({ held }) => new Set(held?.map(({ name }) => name)), () => null);
  return tab => held?.has(lock(tab)) ?? false;
}
