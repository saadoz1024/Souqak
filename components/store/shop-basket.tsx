"use client";
import { useEffect, useRef, useState } from "react";
import type { Locale, Product } from "../../lib/catalog";
import { stores } from "../../lib/labels";
import { changeStored, deviceLines, readStored, storedLines, sums, type Change, type Refused } from "../../lib/shop-basket";
import type { Basket } from "../../lib/server/shopper-basket";
import type { Visitor } from "../../lib/visitor";
import { useBasket } from "../basket";

type Wish = { quantity?: number | null; saved?: boolean };
type Job = { change: Change; done: (refused: Refused | null) => void };

/** The basket of every shop page: the account's for a signed-in person, this device's for a guest. */
export function useShopBasket({ lang, products, pictures = {}, visitor, first }: {
  lang: Locale;
  /** The whole public list. The basket of the device forgets a product that is not in it. */
  products: Product[];
  pictures?: Record<string, string | null>;
  visitor: Visitor;
  /** The account's basket as the server read it for this page, or null. */
  first: Basket | null;
}) {
  const device = useBasket(products);
  const account = visitor === "in";
  const [stored, setStored] = useState(first);
  const newest = useRef(first);
  // What the person has just chosen shows at once. The server's answer replaces it.
  const [wishes, setWishes] = useState<Record<string, Wish>>({});
  const [refused, setRefused] = useState<Refused | null>(account && !first ? "unavailable" : null);
  const jobs = useRef<Job[]>([]);
  const working = useRef(false);
  const adding = useRef(new Map<string, Promise<boolean>>());

  function accept(basket: Basket) {
    // An answer that was asked for earlier may arrive later.
    if (newest.current && BigInt(basket.revision) < BigInt(newest.current.revision)) return;
    newest.current = basket;
    setStored(basket);
  }
  useEffect(() => { if (first) accept(first); }, [first]);
  useEffect(() => {
    if (!account) return;
    // The basket may have changed on another device or in another tab.
    const look = async () => {
      if (working.current) return;
      const answer = await readStored();
      if ("value" in answer) accept(answer.value);
      else if (answer.refused === "signed_out") setRefused("signed_out");
    };
    addEventListener("focus", look);
    addEventListener("pageshow", look);
    return () => { removeEventListener("focus", look); removeEventListener("pageshow", look); };
  }, [account]);

  const same = (a: Change, b: Change) => "slug" in a && "slug" in b && a.type === b.type && a.slug === b.slug;

  // One change at a time, because each needs the revision that the one before it answered.
  async function work() {
    if (working.current) return;
    working.current = true;
    while (jobs.current.length) {
      let failure: Refused | null = null;
      if (!newest.current) {
        const answer = await readStored();
        if ("value" in answer) accept(answer.value); else failure = answer.refused;
      }
      const { change, done } = jobs.current.shift()!;
      if (!failure) {
        const answer = await changeStored(newest.current!.revision, change);
        if ("value" in answer) accept(answer.value); else failure = answer.refused;
      }
      if (failure) {
        for (const job of jobs.current.splice(0)) job.done(failure);
        const answer = failure === "signed_out" ? null : await readStored();
        if (answer && "value" in answer) accept(answer.value);
        setWishes({});
        setRefused(failure);
      } else if ("slug" in change && !jobs.current.some(job => same(job.change, change))) {
        setWishes(({ [change.slug]: wish, ...rest }) => {
          const left = { ...wish };
          delete left[change.type === "save" ? "saved" : "quantity"];
          return Object.keys(left).length ? { ...rest, [change.slug]: left } : rest;
        });
      }
      done(failure);
    }
    working.current = false;
  }
  /** Null once it is saved, else the reason. */
  function save(change: Change): Promise<Refused | null> {
    setRefused(null);
    if ("slug" in change) setWishes(all => ({
      ...all, [change.slug]: { ...all[change.slug], ...(change.type === "save" ? { saved: change.saved } : { quantity: change.quantity }) },
    }));
    return new Promise(done => {
      // Only the last of several quick clicks on one product is sent.
      const earlier = jobs.current.findIndex(job => same(job.change, change));
      const replaced = earlier < 0 ? [] : jobs.current.splice(earlier, 1);
      jobs.current.push({ change, done: answer => { for (const job of replaced) job.done(answer); done(answer); } });
      void work();
    });
  }

  const forget = () => setRefused(null);
  /** A double click adds one: the second click gets the answer of the first. */
  function once(slug: string, work: () => Promise<boolean>): Promise<boolean> {
    const running = adding.current.get(slug);
    if (running) return running;
    const answer = work();
    adding.current.set(slug, answer);
    void Promise.allSettled([answer, new Promise(done => setTimeout(done, 600))]).then(() => adding.current.delete(slug));
    return answer;
  }
  if (!account) {
    const lines = deviceLines(device.items, products, pictures, slug => stores.find(store => store.slug === slug)?.[lang] ?? slug);
    return {
      account, device, lines, items: device.items, saved: device.saved, count: device.count, loaded: device.loaded || device.error,
      refused: device.error ? "device" as const : null, forget,
      add: (slug: string) => once(slug, async () => { device.add(slug, 1); return true; }),
      set: (slug: string, quantity: number | null) => device.quantity(slug, quantity ?? 0),
      toggle: (slug: string) => device.toggle(slug),
      clear: async () => await device.prepareBasketClear()() === "cleared",
      save,
    };
  }

  const items: Record<string, number> = {};
  const saved = new Set<string>();
  for (const item of stored?.items ?? []) {
    if (item.quantity !== null) items[item.slug] = item.quantity;
    if (item.saved) saved.add(item.slug);
  }
  for (const [slug, wish] of Object.entries(wishes)) {
    if (wish.quantity === null) delete items[slug];
    else if (wish.quantity !== undefined) items[slug] = wish.quantity;
    if (wish.saved !== undefined) saved[wish.saved ? "add" : "delete"](slug);
  }
  const known = stored ? storedLines(stored) : [];
  const lines = known.flatMap(line => items[line.slug] ? [{ ...line, quantity: items[line.slug]! }] : []);
  const added = Object.keys(items).filter(slug => !known.some(line => line.slug === slug));
  return {
    account, device, lines, items, saved: [...saved], loaded: stored !== null, refused, forget,
    count: sums(lines).count + added.reduce((sum, slug) => sum + items[slug]!, 0),
    add: (slug: string) => once(slug, async () => await save({ type: "quantity", slug, quantity: Math.min(99, (items[slug] ?? 0) + 1) }) === null),
    set: (slug: string, quantity: number | null) => void save({ type: "quantity", slug, quantity }),
    toggle: (slug: string) => void save({ type: "save", slug, saved: !saved.has(slug) }),
    clear: async () => await save({ type: "clear" }) === null,
    save,
  };
}

export type ShopBasket = ReturnType<typeof useShopBasket>;
