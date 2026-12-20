import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { isValidElement, type ReactElement } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import ts from "typescript";
import { POST } from "../app/api/supplier/quote-preview/route.ts";
import { bootstrap, checkSession } from "../lib/dashboard-server.ts";
import { demoMemberships } from "../lib/demo-data.ts";
import * as client from "../components/dashboards/supplier-quote-preview-client.ts";

const origin = "http://127.0.0.1:3218";
const quoteId = "quote-boxes";
const returnEvent = "souqak-session-returned";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
process.env.SOUQAK_LOCAL_SUPPLIER_QUOTE_PREVIEW = "1";
const { outputText } = ts.transpileModule(
  readFileSync(new URL("../components/dashboards/supplier-quote-preview.tsx", import.meta.url), "utf8"),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
);

type Element = ReactElement<{
  children?: unknown; hidden?: boolean; inert?: boolean; value?: string;
  onClick?: () => void; onChange?: (event: { currentTarget: { value: string } }) => void;
  onSubmit?: (event: { preventDefault: () => void }) => Promise<void>;
  role?: string;
}>;

async function harness(afterEditReply?: (status: string) => Promise<void>) {
  const headers = { origin, host: new URL(origin).host };
  const sessionRequest = new Request(origin + "/api/dashboard/session", { method: "POST", headers });
  const session = await bootstrap(sessionRequest);
  const authenticated = { ...headers, cookie: session.headers.get("set-cookie")!.split(";")[0] };
  const calls: { body: Record<string, unknown>; signal: AbortSignal | null | undefined; view: Element | null }[] = [];
  type Release = (change?: (reply: Response) => Promise<Response>) => Promise<number>;
  const responses: Promise<Release>[] = [];
  let hold = false;

  const exports = { default: null as null | ((props: { lang: string; quoteId: string }) => Element | null) };
  const listeners = new Map<string, () => void>();
  const intervals = new Set<() => void>();
  const timers = new Map<number, () => void>();
  let committed: Element | null = null;
  let effectQueue: (() => void)[] = [];
  let timeout = 0;
  let index = 0;
  let frame: unknown[] = [];
  const frames = new Map<string, unknown[]>();
  const registry = new Set<string>();
  const slot = <T,>(initialize: () => T): T => (frame[index++] ??= initialize()) as T;
  function effect(run: () => void | (() => void), dependencies: unknown[]) {
    const state = slot<{ values?: unknown[]; cleanup?: () => void }>(() => ({}));
    if (state.values?.length === dependencies.length &&
        dependencies.every((value, i) => Object.is(value, state.values?.[i]))) return;
    state.values = dependencies;
    effectQueue.push(() => {
      state.cleanup?.();
      state.cleanup = run() || undefined;
    });
  }

  // Render the actual component tree and retain hook state at each mounted position.
  // Browser focus, paint and platform accessibility still need the serial UI run.
  function expand(value: unknown, path = "preview"): unknown {
    if (Array.isArray(value)) return value.map((child, i) => expand(child, path + "." + i));
    if (!isValidElement(value)) return value;
    const element = value as Element;
    if (typeof element.type !== "function") {
      return { ...element, props: { ...element.props, children: expand(element.props.children, path + ".children") } };
    }
    const key = path + "." + element.type.name;
    registry.add(key);
    if (!frames.has(key)) frames.set(key, []);
    frame = frames.get(key)!;
    index = 0;
    const renderFunction = element.type as (props: Element["props"]) => unknown;
    return expand(renderFunction(element.props), key);
  }

  function render(): Element | null {
    registry.clear();
    const result = expand(jsx(exports.default!, { lang: "en", quoteId })) as Element | null;
    for (const key of frames.keys()) if (!registry.has(key)) frames.delete(key);
    committed = result;
    const effects = effectQueue;
    effectQueue = [];
    for (const run of effects) run();
    return result;
  }

  runInNewContext(outputText, {
    exports,
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs };
      if (name === "react-dom") return { flushSync: (run: () => void) => { run(); render(); } };
      if (name === "react") return {
        useRef: (value: unknown) => slot(() => ({ current: value })),
        useId: () => slot(() => "quote-preview-id"),
        useMemo: (create: () => unknown) => slot(create),
        useState(value: unknown) {
          const state = slot(() => ({ value }));
          return [state.value, (next: unknown) => {
            state.value = typeof next === "function" ? next(state.value) : next;
          }];
        },
        useEffect: effect,
        useLayoutEffect: effect,
      };
      if (name.endsWith(".css")) return { default: {} };
      assert.equal(name, "./supplier-quote-preview-client.ts");
      return {
        ...client,
        createSupplierPreviewClient: (id: string) => {
          const transport = client.createSupplierPreviewClient(id, (path, init) => {
            calls.push({ body: JSON.parse(String(init.body)), signal: init.signal, view: committed });
            const result = POST(new Request(origin + path, {
              ...init, headers: { ...authenticated, ...Object.fromEntries(new Headers(init.headers)) },
            }));
            if (!hold) return result;
            return new Promise(resolve => responses.push(Promise.resolve(async (change) => {
              const reply = await result;
              resolve(change ? await change(reply) : reply);
              await setImmediate();
              return reply.status;
            })));
          });
          return {
            ...transport,
            async request(edits?: Parameters<typeof transport.request>[0]) {
              const reply = await transport.request(edits);
              if (edits) await afterEditReply?.(reply.status);
              return reply;
            },
          };
        },
      };
    },
    document: { hidden: false },
    window: {
      setInterval: (fn: () => void) => { intervals.add(fn); return fn; },
      clearInterval: (fn: () => void) => { intervals.delete(fn); },
      setTimeout: (fn: () => void) => { timers.set(++timeout, fn); return timeout; },
      clearTimeout: (id: number) => { timers.delete(id); },
      addEventListener: (event: string, fn: () => void) => { listeners.set(event, fn); },
      removeEventListener: (event: string) => { listeners.delete(event); },
    },
  });
  render();
  await setImmediate();
  locate(render(), element => element.type === "button").props.onClick!();

  return {
    render, calls,
    hold: () => { hold = true; },
    reply: async () => {
      const response = responses.shift();
      assert.ok(response, "expected an outstanding supplier response");
      return response;
    },
    resumed: () => {
      assert.equal(checkSession(new Request(origin + "/api/dashboard/session", { headers: authenticated })).status, 204);
      listeners.get(returnEvent)!();
    },
    poll: () => { for (const fn of intervals) fn(); },
    expire: () => { for (const fn of [...timers.values()]) fn(); },
  };
}

function elements(value: unknown, visible = false): Element[] {
  if (Array.isArray(value)) return value.flatMap(child => elements(child, visible));
  if (!isValidElement(value)) return [];
  const element = value as Element;
  if (visible && (element.props.hidden || element.props.inert)) return [];
  return [element, ...elements(element.props.children, visible)];
}

function locate(value: unknown, predicate: (element: Element) => boolean) {
  const found = elements(value, true).find(predicate);
  assert.ok(found);
  return found;
}

function concealed(tree: Element | null) {
  const protectedControls = elements(tree, true).filter(element =>
    ["form", "input", "textarea", "button", "strong"].includes(String(element.type)));
  assert.deepEqual(protectedControls.map(element => element.type), [], "protected controls exposed during supplier check");
  assert.ok(elements(tree).some(element => element.props.hidden && element.props.inert
    && elements(element.props.children).some(child => child.type === "form")));
}

function draft(ui: Awaited<ReturnType<typeof harness>>) {
  const editor = ui.render();
  const [delivery, notes] = elements(editor, true).filter(element => element.type === "textarea");
  delivery.props.onChange!({ currentTarget: { value: "Sample delivery" } });
  notes.props.onChange!({ currentTarget: { value: "Sample note" } });
  const inputs = elements(editor, true).filter(element => element.type === "input");
  inputs.at(-1)!.props.onChange!({ currentTarget: { value: "0.00" } });
}

test("a general 204 cannot expose totals or unsent fields while a supplier 403 is delayed", async t => {
  const ui = await harness();
  draft(ui);
  await locate(ui.render(), element => element.type === "form").props.onSubmit!({ preventDefault() {} });
  assert.equal(locate(ui.render(), element => element.type === "strong").type, "strong");
  const member = demoMemberships[0];
  member.active = false;
  t.after(() => { member.active = true; });
  ui.hold();
  ui.resumed();
  concealed(ui.calls.at(-1)!.view);
  concealed(ui.render());
  assert.equal(await (await ui.reply())(), 403);
  const view = ui.render();
  assert.equal(view?.props.children, "The preview is no longer available.");
  assert.equal(elements(view).some(element => element.type === "textarea"), false);
});

test("the current same-scope check resumes unsent input without replaying a calculation", async () => {
  const ui = await harness();
  draft(ui);
  ui.hold();
  ui.poll();
  concealed(ui.calls.at(-1)!.view);
  concealed(ui.render());
  assert.equal(await (await ui.reply())(), 200);
  const view = ui.render();
  assert.deepEqual(elements(view, true).filter(element => element.type === "textarea").map(element => element.props.value),
    ["Sample delivery", "Sample note"]);
  assert.equal(elements(view, true).filter(element => element.type === "input").at(-1)?.props.value, "0.00");
  assert.equal(ui.calls.length, 2);
  assert.ok(ui.calls.every(call => !("edits" in call.body)
    && !JSON.stringify(call.body).includes("Sample")));
});

test("a stale successful poll cannot reopen the preview during or after the newer denial", async () => {
  const member = demoMemberships[0];
  for (const denyFirst of [false, true]) {
    const ui = await harness();
    draft(ui);
    ui.hold();
    ui.poll();
    const stale = await ui.reply();
    // Let the original authorized response finish on the server while delivery stays held.
    await setImmediate();
    member.active = false;
    try {
      ui.resumed();
      const denial = await ui.reply();
      assert.equal(ui.calls[1].signal?.aborted, true);
      if (denyFirst) {
        assert.equal(await denial(), 403);
        assert.equal(ui.render()?.props.children, "The preview is no longer available.");
        assert.equal(await stale(), 200);
      } else {
        assert.equal(await stale(), 200);
        concealed(ui.render());
        assert.equal(await denial(), 403);
      }
      assert.equal(ui.render()?.props.children, "The preview is no longer available.");
    } finally {
      member.active = true;
    }
  }
});

test("expiry and changed scope discard the editor while an earlier result is in flight", async () => {
  for (const changeScope of [false, true]) {
    const ui = await harness();
    draft(ui);
    ui.hold();
    ui.poll();
    const respond = await ui.reply();
    if (!changeScope) ui.expire();
    const staleStatus = await respond(changeScope ? async reply => {
      const headers = new Headers(reply.headers);
      headers.set("X-Session-Instance", "f".repeat(32));
      return Response.json(await reply.json(), { headers });
    } : undefined);
    assert.equal(staleStatus, 200);
    assert.equal(ui.render()?.props.children, "The preview is no longer available.");
    assert.equal(elements(ui.render()).some(element => element.type === "textarea"), false);
  }
});

test("an in-flight edit cannot race a newer check or submit again during reauthorization", async () => {
  const ui = await harness();
  draft(ui);
  ui.hold();
  const submit = locate(ui.render(), element => element.type === "form").props.onSubmit!;
  const pending = submit({ preventDefault() {} });
  const edit = await ui.reply();
  ui.resumed();
  const check = await ui.reply();
  concealed(ui.calls.at(-1)!.view);
  await submit({ preventDefault() {} });
  assert.equal(ui.calls.length, 3);
  assert.equal(ui.calls[1].signal?.aborted, true);
  assert.equal(await check(), 200);
  assert.equal(await edit(), 200);
  await pending;
  const view = ui.render();
  assert.equal(elements(view, true).some(element => element.type === "strong"), false);
  assert.equal(elements(view, true).filter(element => element.type === "textarea").at(-1)?.props.value, "Sample note");
  assert.equal(ui.calls.filter(call => "edits" in call.body).length, 1);
  assert.ok(ui.calls.every(call => !JSON.stringify(call.body).includes("Sample")));
});

test("a cleared client scope cannot be reacquired to resume the old editor", async () => {
  const editRejected = Promise.withResolvers<string>();
  const deliverDenial = Promise.withResolvers<void>();
  const ui = await harness(status => {
    editRejected.resolve(status);
    return deliverDenial.promise;
  });
  draft(ui);
  const member = demoMemberships[0];
  member.active = false;
  try {
    const pending = locate(ui.render(), element => element.type === "form").props.onSubmit!({ preventDefault() {} });
    assert.equal(await editRejected.promise, "unavailable");
    // Simulate a return before the editor receives the denial that already retired its scope.
    member.active = true;
    ui.resumed();
    await setImmediate();
    assert.equal(ui.calls.length, 2, "a recheck must never issue an unbound request");
    deliverDenial.resolve();
    await pending;
    assert.equal(ui.render()?.props.children, "The preview is no longer available.");
  } finally {
    member.active = true;
    deliverDenial.resolve();
  }
});
