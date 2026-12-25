// A payment company for tests: its own small server, its own pay page. No card, no money, nothing real.
//
//   node tools/test-payment-company.mjs
//
//   SOUQAK_PAYMENT_KEY             the app calls with it, the same value as in the app
//   SOUQAK_PAYMENT_NOTICE_SECRET   signs the notices, the same value as in the app
//   PORT                           4010 on 127.0.0.1. When it is set, as in a container, it listens on 0.0.0.0:
//                                  open that port on 127.0.0.1 only
//   TEST_PAYMENT_PAGES             where the browser finds the pay page, http://127.0.0.1:<port>
//   TEST_PAYMENT_NOTICES           where the app is seen from here, when that is not SOUQAK_ORIGIN: in Compose
//                                  http://app:3000
//   TEST_PAYMENT_LATE_SECONDS      960. Longer than an order holds its stock (15 minutes)
//
// The app:      POST /v1/payments, GET /v1/payments/{id}, POST /v1/payments/{id}/refunds, GET /v1/refunds/{id}
// The shopper:  GET and POST /pay/{id}
// Everything is in memory: after a restart it knows no payment.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

// This computer, or a neighbour in Compose. Nothing is ever sent anywhere else.
const near = /^http:\/\/(?:127\.0\.0\.1|\[::1\]|[a-z][a-z0-9-]*)(?::\d{1,5})?(?:\/|$)/;

const buttons = [
  ["paid", "دفع ناجح", "Paid"],
  ["failed", "رُفض الدفع", "Payment failed"],
  ["given-up", "إلغاء والعودة", "Give up"],
  ["late", "دفع متأخر", "Paid too late"],
  ["twice", "إشعار مكرر", "Paid, told twice"],
  ["wrong-signature", "توقيع خاطئ", "Notice with a wrong signature"],
  ["wrong-amount", "مبلغ مختلف", "Paid another amount"],
  ["no-notice", "دفع بلا إشعار", "Paid, but nobody is told"],
  ["card-refused", "رُفضت البطاقة ويمكن تجربة غيرها", "Card refused, another one can be tried"],
  ["refund-refused", "دفع ناجح يُرفض أول استرداد له", "Paid, and the first refund is refused"],
  ["refund-waits", "دفع ناجح يتأخر استرداده", "Paid, and its refund takes a while"],
];

const escape = text => String(text).replace(/[&<>"']/g, sign => `&#${sign.charCodeAt(0)};`);
const digest = text => createHash("sha256").update(text).digest();
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms).unref(); });

function fail(status, error) {
  throw Object.assign(new Error(error), { status });
}

async function readBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 65_536) fail(413, "too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** `pauses`: how long to wait before a notice that was not taken is sent again. */
export function createTestPaymentCompany({ key, secret, pages, notices, lateMs = 960_000, pauses = [1_000, 5_000, 30_000, 120_000] }) {
  if (!key || !secret) throw new Error("SOUQAK_PAYMENT_KEY and SOUQAK_PAYMENT_NOTICE_SECRET are needed");
  const payments = new Map();
  const byKey = new Map();
  const refunds = new Map();
  const sending = new Set();

  const told = payment => ({ event: payment.event ?? `${payment.id}-open`, payment: payment.id, status: payment.status,
    amount: payment.paid ?? payment.amount, currency: payment.currency });

  async function post(payment, body, signedWith) {
    const target = new URL(payment.notifyUrl);
    const time = String(Date.now());
    const signature = createHmac("sha256", signedWith).update(`${time}.`).update(body).digest("hex");
    try {
      const response = await fetch(notices ? new URL(target.pathname, notices) : target, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), body,
        headers: { "Content-Type": "application/json", "X-Test-Payment-Time": time, "X-Test-Payment-Signature": signature },
      });
      await response.arrayBuffer();
      return response.status;
    } catch {
      return 0;
    }
  }

  // As real companies do: again and again until the app says that it has the notice.
  async function tell(payment) {
    const body = JSON.stringify(told(payment));
    for (const pause of [0, ...pauses]) {
      if (pause) await wait(pause);
      const status = await post(payment, body, secret);
      console.log(`Notice ${payment.status} for ${payment.description}: ${status || "no answer"}`);
      if (status >= 200 && status < 300) return;
    }
  }
  function inBackground(work) {
    const promise = work().catch(() => console.error("A notice was not sent")).finally(() => sending.delete(promise));
    sending.add(promise);
  }

  function end(payment, status, paid = payment.amount) {
    Object.assign(payment, { status, paid, event: `evt_${randomUUID()}` });
  }

  /** What the button does. The returned text stays on the page, null sends the shopper back to the shop. */
  async function press(payment, action) {
    if (payment.status !== "open" || payment.late) return null;
    switch (action) {
      case "paid": end(payment, "paid"); inBackground(() => tell(payment)); return null;
      case "failed": end(payment, "declined"); inBackground(() => tell(payment)); return null;
      case "given-up": end(payment, "cancelled"); inBackground(() => tell(payment)); return null;
      case "twice": end(payment, "paid"); inBackground(async () => { await tell(payment); await tell(payment); }); return null;
      case "wrong-amount": end(payment, "paid", payment.amount + 100); inBackground(() => tell(payment)); return null;
      case "no-notice": end(payment, "paid"); return null;
      case "late":
        // Until then the payment is open, also for whoever asks.
        payment.late = true;
        inBackground(async () => { await wait(lateMs); end(payment, "paid"); await tell(payment); });
        return null;
      case "wrong-signature": {
        // Somebody else pretends to be this company. The payment itself stays open.
        const body = JSON.stringify({ ...told(payment), event: `evt_${randomUUID()}`, status: "paid" });
        const status = await post(payment, body, `not-${secret}`);
        return `HTTP ${status || "-"}`;
      }
      case "card-refused": {
        // The shopper stays here and can try another card, so nothing ended: the notice says "open".
        const status = await post(payment, JSON.stringify({ ...told(payment), event: `evt_${randomUUID()}` }), secret);
        return `HTTP ${status || "-"}`;
      }
      case "refund-refused":
      case "refund-waits":
        payment.nextRefund = action === "refund-waits" ? "pending" : "refused";
        end(payment, "paid");
        inBackground(() => tell(payment));
        return null;
      default: return fail(400, "unknown_button");
    }
  }

  function page(payment, note) {
    const amount = `${(payment.amount / 100).toFixed(2)} ${payment.currency}`;
    const over = payment.status !== "open" || payment.late;
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>شركة دفع تجريبية · Test payment company</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{font:16px/1.6 system-ui,sans-serif;background:#f4f4f5;color:#18181b;margin:0;padding:24px 16px}
main{max-width:420px;margin:auto;background:#fff;border-radius:12px;padding:24px}
h1{font-size:20px;margin:0}strong{display:block;font-size:28px;margin:12px 0}p{margin:8px 0}
button{width:100%;min-height:48px;margin-top:8px;border:1px solid #71717a;border-radius:8px;background:#fff;color:inherit;font:inherit;cursor:pointer}
button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}[value=paid]{background:#166534;border-color:#166534;color:#fff}
</style></head><body><main><h1>شركة دفع تجريبية <span lang="en" dir="ltr">Test payment company</span></h1>
<p>لا بطاقة ولا مال حقيقي. <span lang="en" dir="ltr">No card and no real money.</span></p>
<p dir="ltr">${escape(payment.description)} · ${escape(payment.method)}</p><strong dir="ltr">${escape(amount)}</strong>
${note ? `<p role="status">أجاب التطبيق: <span dir="ltr">${escape(note)}</span> <span lang="en" dir="ltr">(the app answered)</span></p>` : ""}
${over ? `<p>انتهت هذه الصفحة. <span lang="en" dir="ltr">This page is finished.</span></p><p><a href="${escape(payment.returnUrl)}">العودة إلى المتجر · Back to the shop</a></p>`
    : `<form method="post">${buttons.map(([value, ar, en]) =>
      `<button name="action" value="${value}">${ar} · <span lang="en" dir="ltr">${en}</span></button>`).join("")}</form>`}
</main></body></html>`;
  }

  function create(input) {
    const { key: attempt, amount, currency, method, description, return_url: returnUrl, notify_url: notifyUrl,
      expires_at: expiresAt } = input;
    if (typeof attempt !== "string" || !attempt || !Number.isSafeInteger(amount) || amount < 1
      || !/^[A-Z]{3}$/.test(currency) || !near.test(returnUrl) || !near.test(notifyUrl)) fail(400, "invalid");
    const wanted = { amount, currency, method, description, returnUrl, notifyUrl, expiresAt };
    const before = byKey.get(attempt);
    if (before) {
      if (Object.entries(wanted).some(([name, value]) => before[name] !== value)) fail(409, "key_used");
      return before;
    }
    const left = Date.parse(expiresAt) - Date.now();
    if (!(left > 0)) fail(400, "expired");
    const payment = { id: `pay_${randomUUID()}`, status: "open", refunds: new Map(), ...wanted };
    payments.set(payment.id, payment);
    byKey.set(attempt, payment);
    // The page runs out by itself. Only the button "late" has paid by then, and tells it later.
    setTimeout(() => {
      if (payment.status !== "open" || payment.late) return;
      end(payment, "cancelled");
      inBackground(() => tell(payment));
    }, left).unref();
    return payment;
  }

  /** The same key always gets the same answer, also when that was a no. */
  function refund(payment, { key: attempt, amount, currency }) {
    if (typeof attempt !== "string" || !attempt || !Number.isSafeInteger(amount) || amount < 1
      || currency !== payment.currency) fail(400, "invalid");
    const before = payment.refunds.get(attempt);
    if (before) return before.amount === amount ? before : fail(409, "key_used");
    const back = [...payment.refunds.values()].reduce((sum, one) => sum + (one.status === "refused" ? 0 : one.amount), 0);
    if (payment.status !== "paid" || back + amount > payment.paid) fail(409, "too_much");
    const made = { id: `ref_${randomUUID()}`, amount, status: payment.nextRefund ?? "refunded", asked: 0 };
    payment.nextRefund = undefined;
    payment.refunds.set(attempt, made);
    refunds.set(made.id, made);
    return made;
  }

  async function handle(request, response) {
    const json = (status, body) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    const [, area, second, id, last, ...more] = new URL(request.url, "http://company").pathname.split("/");
    if (area === "pay" && second && !id) {
      const payment = payments.get(second) ?? fail(404, "missing");
      let note = null;
      if (request.method === "POST") {
        note = await press(payment, new URLSearchParams(await readBody(request)).get("action"));
        if (note === null) return response.writeHead(303, { Location: payment.returnUrl, "Cache-Control": "no-store" }).end();
      } else if (request.method !== "GET") fail(405, "method");
      return response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }).end(page(payment, note));
    }
    if (area === "health" && !second) return json(200, { ok: true });
    if (area !== "v1" || !["payments", "refunds"].includes(second) || more.length) fail(404, "missing");
    if (!timingSafeEqual(digest(request.headers.authorization ?? ""), digest(`Bearer ${key}`))) fail(401, "key");
    const input = request.method === "POST" ? JSON.parse(await readBody(request)) : null;
    if (second === "refunds") {
      const made = (!input && !last && refunds.get(id)) || fail(404, "missing");
      // A bank takes its time. Asked for the third time, the money is back.
      if (made.status === "pending" && ++made.asked > 2) made.status = "refunded";
      return json(200, { refund: made.id, status: made.status });
    }
    if (input && !id) {
      const payment = create(input);
      return json(200, { payment: payment.id, page: new URL(`/pay/${payment.id}`, company.pages).href });
    }
    const payment = payments.get(id) ?? fail(404, "missing");
    if (!input && !last) return json(200, told(payment));
    if (input && last === "refunds") {
      const made = refund(payment, input);
      return json(200, { refund: made.id, status: made.status });
    }
    return fail(404, "missing");
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(error => {
      const status = error.status ?? (error instanceof SyntaxError ? 400 : 500);
      if (status === 500) console.error("The test payment company failed:", error.name);
      if (!response.headersSent) response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error.status ? error.message : "failed" }));
    });
  });

  const company = {
    pages,
    /** Resolves with the port. 0 takes a free one. */
    listen: (port = 0, host = "127.0.0.1") => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        company.pages ??= `http://127.0.0.1:${server.address().port}`;
        resolve(server.address().port);
      });
    }),
    /** Resolves when no notice is on its way any more. */
    async quiet() { while (sending.size) await Promise.all(sending); },
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
  return company;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { env } = process;
  const company = createTestPaymentCompany({
    key: env.SOUQAK_PAYMENT_KEY, secret: env.SOUQAK_PAYMENT_NOTICE_SECRET,
    pages: env.TEST_PAYMENT_PAGES || undefined, notices: env.TEST_PAYMENT_NOTICES || undefined,
    lateMs: Number(env.TEST_PAYMENT_LATE_SECONDS || 960) * 1000,
  });
  const port = await company.listen(Number(env.PORT || 4010), env.PORT ? "0.0.0.0" : "127.0.0.1");
  console.log(`Test payment company on port ${port}. No card, no money.`);
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { void company.close().then(() => process.exit(0)); });
}
