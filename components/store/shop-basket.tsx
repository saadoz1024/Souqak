"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { changeStored, deviceLines, lineKey, pieces, readStored, storedLines, type Change, type Line, type Refusal, type Refused, type ShopProduct } from "../../lib/shop-basket";
import type { Basket } from "../../lib/server/shopper-basket";
import type { Visitor } from "../../lib/visitor";
import { useBasket } from "../basket";

type Place = Pick<Line, "slug" | "optionId">;
type Wish = { quantity?: number | null; saved?: boolean };
/** One more than what lies in the basket when it is sent, because the page may not have read it yet. */
type Wanted = Change | { type: "add"; slug: string };
/** `quiet`: who asked shows the refusal of one product by themselves. */
type Job = { change: Wanted; quiet: boolean; asked?: { revision: string } | undefined; done: (refusal: Refusal | null) => void };
const none: Refused[] = ["signed_out", "other_account"];

/** The basket of every shop page: the account's for a signed-in person, this device's for a guest. */
export function useShopBasket({ lang, products, pictures = {}, visitor, owner, first }: {
  lang: Locale;
  /** The whole public list. The basket of the device forgets a product that is not in it. */
  products: ShopProduct[];
  pictures?: Record<string, string | null>;
  visitor: Visitor;
  /** The account that this page was drawn for. Null for a guest, and when nobody could check the session. */
  owner: string | null;
  /** The account's basket as the server read it for this page, or null. */
  first: Basket | null;
}) {
  const device = useBasket(products);
  const account = visitor === "in";
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [reading, setReading] = useState(false);
  const [held, setHeld] = useState({ owner, basket: first });
  // A basket shows only to the account that it belongs to.
  const stored = held.owner === owner ? held.basket : null;
  const newest = useRef(first);
  const whose = useRef(owner);
  // What the person has just chosen shows at once. The server's answer replaces it.
  const [wishes, setWishes] = useState<Record<string, Wish>>({});
  const [refused, show] = useState<Refused | null>(null);
  // The same, for who waits: the page is drawn a moment later.
  const why = useRef<Refused | null>(null);
  const setRefused = (now: Refused | null) => { why.current = now; show(now); };
  const jobs = useRef<Job[]>([]);
  const working = useRef(false);
  const waiting = useRef<((fine: boolean) => void)[]>([]);
  /** The basket that the newest question about all of it was opened for. */
  const asked = useRef<{ revision: string } | undefined>(undefined);
  const adding = useRef(new Map<string, Promise<boolean>>());

  function accept(basket: Basket, of: string | null) {
    // Nobody could say whose page this is, so nobody can say whose basket came.
    if (of === null || of !== whose.current) return;
    // An answer that was asked for earlier may arrive later.
    if (newest.current && BigInt(basket.revision) < BigInt(newest.current.revision)) return;
    newest.current = basket;
    setHeld({ owner: of, basket });
  }
  /** The session is over, or it is somebody else's now: nothing of the last person stays on the page.
   * It is not loaded again by itself: the person reads first why it is empty. */
  function leave(why: Refused) {
    for (const job of jobs.current.splice(0)) job.done({ refused: why });
    newest.current = null;
    setHeld({ owner: whose.current, basket: null });
    setWishes({});
    setRefused(why);
  }
  useEffect(() => {
    if (whose.current !== owner) {
      whose.current = owner;
      newest.current = null;
      for (const job of jobs.current.splice(0)) job.done({ refused: "other_account" });
      setWishes({});
      setRefused(null);
      setHeld({ owner, basket: null });
    }
    if (first) accept(first, owner);
  }, [first, owner]);
  useEffect(() => {
    if (!account) return;
    // The basket may have changed on another device or in another tab.
    const look = async () => {
      if (working.current || owner === null) return;
      const answer = await readStored(fetch, owner);
      // A press meanwhile was made for what the page showed. The server says so if that is old.
      if (working.current || whose.current !== owner) return;
      if ("value" in answer) {
        accept(answer.value, owner);
        // The same person is back.
        if (why.current && none.includes(why.current)) setRefused(null);
      } else if (none.includes(answer.refused)) leave(answer.refused);
    };
    addEventListener("focus", look);
    addEventListener("pageshow", look);
    return () => { removeEventListener("focus", look); removeEventListener("pageshow", look); };
  }, [account, owner]);
  async function retry() {
    if (!account) return device.read();
    setRefused(null);
    // Without a known account only the server may say whose basket it is.
    if (owner === null) return refresh(() => router.refresh());
    setReading(true);
    const answer = await readStored(fetch, owner);
    setReading(false);
    if (whose.current !== owner) return;
    if (!("value" in answer)) return none.includes(answer.refused) ? leave(answer.refused) : undefined;
    accept(answer.value, owner);
    // What else the page could not read.
    refresh(() => router.refresh());
  }

  const keyOf = (change: Wanted) => "slug" in change ? lineKey(change.slug, "optionId" in change ? change.optionId : null) : "";
  const kind = ({ type }: Wanted) => type === "add" ? "quantity" : type;
  const same = (a: Wanted, b: Wanted) => "slug" in a && "slug" in b && kind(a) === kind(b) && keyOf(a) === keyOf(b);

  // One change at a time, because each needs the revision that the one before it answered.
  async function work() {
    if (working.current) return;
    working.current = true;
    let current: Job | undefined;
    try {
      while (jobs.current.length) {
        const by = whose.current;
        let failure: Refusal | null = by === null ? { refused: "unavailable" } : null;
        if (!failure && !newest.current) {
          const answer = await readStored(fetch, by);
          if ("value" in answer) accept(answer.value, by); else failure = answer;
        }
        const job = current = jobs.current.shift();
        // Another account came meanwhile, and its page has nothing to send.
        if (!job) break;
        const { change, quiet, done } = job, now = newest.current, seen = job.asked?.revision;
        if (!failure && now) {
          const answer = await changeStored(seen ?? now.revision, change.type !== "add" ? change : {
            type: "quantity", slug: change.slug,
            quantity: Math.min(99, (now.items.find(item => item.slug === change.slug && !item.optionId)?.quantity ?? 0) + 1),
          }, fetch, by);
          if ("value" in answer) {
            accept(answer.value, by);
            // Only what this page itself has changed since is part of what the person saw.
            if (asked.current?.revision === now.revision) asked.current.revision = answer.value.revision;
          } else failure = answer;
        }
        if (failure && by !== whose.current) failure = { refused: "other_account" };
        else if (failure && none.includes(failure.refused)) leave(failure.refused);
        else if (failure && !(quiet && failure.field)) {
          const answer = await readStored(fetch, by);
          if ("value" in answer) accept(answer.value, by);
          // Also what was pressed during that reading: it was meant for the basket that the page showed then.
          for (const job of jobs.current.splice(0)) job.done(failure);
          setWishes({});
          if (!(quiet && failure.refused === "used")) setRefused(failure.refused);
        } else if ("slug" in change && !jobs.current.some(job => same(job.change, change))) {
          setWishes(({ [keyOf(change)]: wish, ...rest }) => {
            const left = { ...wish };
            delete left[change.type === "save" ? "saved" : "quantity"];
            return Object.keys(left).length ? { ...rest, [keyOf(change)]: left } : rest;
          });
        }
        done(failure);
        current = undefined;
      }
    } catch {
      // Not expected. Nobody knows what was saved, and nothing pressed since stays on the page as if it were.
      for (const job of [...(current ? [current] : []), ...jobs.current.splice(0)]) job.done({ refused: "unconfirmed" });
      setWishes({});
      setRefused("unconfirmed");
    } finally {
      // Otherwise every later press would show and never be sent.
      working.current = false;
      for (const go of waiting.current.splice(0)) go(why.current === null);
    }
  }
  /** Once every press has its answer from the server: whether nothing was refused. What was refused before is on the page already, and does not count again. */
  const settled = () => new Promise<boolean>(go => { if (working.current) waiting.current.push(go); else go(true); });
  /** Null once it is saved, else the reason. */
  function save(change: Wanted, quiet = false, asked?: Job["asked"]): Promise<Refusal | null> {
    setRefused(null);
    const key = keyOf(change), wish: Wish | null = change.type === "save" ? { saved: change.saved } : change.type === "quantity" ? { quantity: change.quantity }
      // How many there will be is only known once the basket is read.
      : change.type === "add" && stored ? { quantity: Math.min(99, (items[key] ?? 0) + 1) } : null;
    if (wish) setWishes(all => ({ ...all, [key]: { ...all[key], ...wish } }));
    return new Promise(done => {
      // Only the last of several quick clicks on one product is sent.
      const earlier = change.type === "add" ? -1 : jobs.current.findIndex(job => job.change.type === change.type && same(job.change, change));
      const replaced = earlier < 0 ? [] : jobs.current.splice(earlier, 1);
      jobs.current.push({ change, quiet, asked, done: answer => { for (const job of replaced) job.done(answer); done(answer); } });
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
  const items: Record<string, number> = {};
  const saved = new Set<string>();
  if (!account) {
    const lines = deviceLines(device.items, products, pictures, lang, device.hidden);
    return {
      account, device, lines, items: device.items, saved: device.saved, count: pieces(lines), loaded: device.loaded,
      refused: device.error ? device.loaded ? "device" as const : "device_unread" as const : refused, busy: false, owner, retry, forget,
      add: (slug: string) => once(slug, () => { setRefused(null); return device.add(slug, 1); }),
      set: ({ slug }: Place, quantity: number | null) => { setRefused(null); return device.quantity(slug, quantity ?? 0); },
      toggle: (slug: string) => device.toggle(slug),
      prepareClear: () => {
        const clear = device.prepareBasketClear();
        return async () => {
          setRefused(null);
          const answer = await clear();
          if (answer === "changed") setRefused("stale");
          return answer === "cleared";
        };
      },
      held: () => [] as Basket["items"], save, settled,
    };
  }

  for (const item of stored?.items ?? []) {
    if (item.quantity !== null) items[lineKey(item.slug, item.optionId)] = item.quantity;
    if (item.saved) saved.add(item.slug);
  }
  for (const [key, wish] of Object.entries(wishes)) {
    if (wish.quantity === null) delete items[key];
    else if (wish.quantity !== undefined) items[key] = wish.quantity;
    if (wish.saved !== undefined) saved[wish.saved ? "add" : "delete"](key);
  }
  const known = stored ? storedLines(stored, lang) : [];
  const lines = known.flatMap(line => items[line.key] ? [{ ...line, quantity: items[line.key]! }] : []);
  const added = Object.keys(items).filter(key => !known.some(line => line.key === key));
  const busy = reading || refreshing;
  return {
    account, device, lines, items, saved: [...saved], loaded: stored !== null, busy, owner, retry, forget,
    // Without a basket that is said, however often it was tried. `busy` says that it is being tried now.
    refused: refused ?? (!stored ? "unavailable" as const : null),
    count: pieces(lines) + added.reduce((sum, key) => sum + items[key]!, 0),
    add: (slug: string) => once(slug, async () => await save({ type: "add", slug }) === null),
    /** True once it is saved. */
    set: async ({ slug, optionId }: Place, quantity: number | null) => await save({ type: "quantity", slug, ...(optionId && { optionId }), quantity }) === null,
    toggle: (slug: string) => void save({ type: "save", slug, saved: !saved.has(slug) }),
    /** Asked when the question opens. What was added elsewhere since then is not cleared: the server refuses. */
    prepareClear: () => {
      const basket = asked.current = stored ? { revision: stored.revision } : undefined;
      return async () => await save({ type: "clear" }, false, basket) === null;
    },
    /** What the server answered last. */
    held: () => newest.current?.items ?? [],
    save,
    settled,
  };
}

export type ShopBasket = ReturnType<typeof useShopBasket>;
