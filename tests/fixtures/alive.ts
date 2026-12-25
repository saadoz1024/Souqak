// Runs one of our components with its state, without a browser: it is drawn, its effects run, and a press draws it again.
// Only what these pages use of React is here. How a page looks is for the browser checks.
import { registerHooks } from "node:module";
import { Fragment } from "react";
import "./draw.ts";

type Props = Record<string, any>;
export type Part = { type: string; props: Props; parts: (Part | string)[] };

registerHooks({
  resolve: (specifier, context, next) => specifier === "react" && context.parentURL?.includes("/components/")
    ? { shortCircuit: true, url: import.meta.url } : next(specifier, context),
});

// ---------------------------------------------------------------- What our components get from "react"

let mine: unknown[] = [], at = 0, changed = false;
const effects: (() => void)[] = [];

export function useState<T>(first: T | (() => T)) {
  const kept = (mine[at++] ??= { now: typeof first === "function" ? (first as () => T)() : first }) as { now: T };
  return [kept.now, (next: T | ((now: T) => T)) => {
    const value = typeof next === "function" ? (next as (now: T) => T)(kept.now) : next;
    if (!Object.is(value, kept.now)) { kept.now = value; changed = true; }
  }] as const;
}
export const useRef = <T>(first: T) => (mine[at++] ??= { current: first }) as { current: T };
export const useId = () => { const n = at; return useRef("id-" + n).current; };
export function useEffect(work: () => void | (() => void), needs?: readonly unknown[]) {
  const own = mine, n = at++, last = own[n] as { needs?: readonly unknown[]; end?: void | (() => void) } | undefined;
  if (last && needs?.every((one, i) => Object.is(one, last.needs?.[i]))) return;
  const now: NonNullable<typeof last> = { needs };
  own[n] = now;
  effects.push(() => { if (last?.end) last.end(); now.end = work(); });
}

// ---------------------------------------------------------------- What they get from the browser

export type Sent = { address: string; method: string; headers: Headers; body: any };
/** Where the page went and what it sent. `answer` is the server. */
export function browser(answer: (sent: Sent) => Response | Promise<Response>) {
  const went: string[] = [], sent: Sent[] = [], kept = new Map<string, string>();
  const parts = {
    window: globalThis, location: { assign: (to: string) => { went.push(to); }, reload: () => { went.push("reload"); } },
    document: { getElementById: () => null }, addEventListener() {}, removeEventListener() {}, requestAnimationFrame: (work: () => void) => { work(); return 0; },
    sessionStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => { kept.set(name, value); }, removeItem: (name: string) => { kept.delete(name); } },
    fetch: async (address: string, { method = "GET", headers, body }: RequestInit) => {
      const one = { address, method, headers: new Headers(headers), body: typeof body === "string" ? JSON.parse(body) : body };
      sent.push(one);
      return answer(one);
    },
  };
  for (const [name, value] of Object.entries(parts)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return { went, sent };
}

// ---------------------------------------------------------------- Drawing

const words = (part: Part | string): string => typeof part === "string" ? part : part.parts.map(words).join("");
const everything = (parts: (Part | string)[]): Part[] => parts.flatMap(part => typeof part === "string" ? [] : [part, ...everything(part.parts)]);

export async function show(component: unknown, props: Props) {
  // A component keeps its state while it stands in the same place.
  const states = new Map<string, unknown[]>();
  let page: (Part | string)[] = [];
  const walk = (node: any, path: string): (Part | string)[] => {
    if (node === null || node === undefined || typeof node === "boolean") return [];
    if (Array.isArray(node)) return node.flatMap((one, i) => walk(one, `${path}/${one?.key ?? i}`));
    if (typeof node !== "object") return [String(node)];
    const { type, props } = node as { type: any; props: Props };
    if (type === Fragment) return walk(props.children, path + "/");
    if (typeof type !== "function") return [{ type, props, parts: walk(props.children, `${path}/${type}`) }];
    const place = `${path}/${type.name}`, outside = { mine, at };
    if (!states.has(place)) states.set(place, []);
    mine = states.get(place)!;
    at = 0;
    const made = type(props);
    ({ mine, at } = outside);
    return walk(made, place);
  };
  /** Draws until nothing changes any more. */
  async function settle() {
    for (let quiet = 0; quiet < 8;) {
      if (changed) { changed = false; quiet = 0; page = walk({ type: component, props }, ""); for (const work of effects.splice(0)) work(); }
      else { quiet++; await new Promise(done => { setTimeout(done); }); }
    }
  }
  changed = true;
  await settle();
  const all = (type: string) => everything(page).filter(part => part.type === type);
  const one = (type: string, fits: (part: Part) => boolean = () => true) => {
    const found = all(type).filter(fits);
    if (found.length !== 1) throw Error(`${found.length} times <${type}> on: ${page.map(words).join(" ")}`);
    return found[0]!;
  };
  return {
    all, one, words,
    text: () => page.map(words).join(" "),
    button: (label: string) => one("button", part => words(part) === label),
    /** Does something, and waits until the page is quiet. */
    act: async (work: () => unknown) => { work(); await settle(); },
  };
}
