import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { inspect } from "node:util";
import {
  readIntegrations, within, type Adapters, type Block, type Env, type IntegrationName, type Mail, type Payment,
  type PaymentStart, type PaymentTestSettings, type RefundRequest, type Sms, type State,
} from "../lib/server/integrations.ts";
import type { FileStore, VirusScanner } from "../lib/server/file-store.ts";
import { simulatedShippingCompany } from "../lib/server/shipping.ts";

// Invented adapters that only remember what they were given.
const got: Record<string, unknown> = {};
const invented = <T>(name: string) => (settings: unknown, origin?: string) => {
  got[name] = { settings, origin };
  return { name } as T;
};
const needs = (...settings: string[]) => Object.fromEntries(settings.map(setting => [setting, setting]));
const parts: Adapters = {
  storage: { needs: { endpoint: "SOUQAK_S3_ENDPOINT", region: "SOUQAK_S3_REGION", bucket: "SOUQAK_S3_BUCKET",
    key: "SOUQAK_S3_KEY", secret: "SOUQAK_S3_SECRET" }, make: invented<FileStore>("storage") },
  scanner: { needs: { address: "SOUQAK_CLAMAV" }, make: invented<VirusScanner>("scanner") },
  mail: { needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" }, make: invented<Mail>("mail") },
  sms: { test: { needs: needs("SOUQAK_SMS_URL"), make: invented<Sms>("sms") } },
  payment: {
    // Written the way the real entry will be: the adapter names exactly the settings it gets.
    test: { needs: { url: "SOUQAK_PAYMENT_URL", key: "SOUQAK_PAYMENT_KEY", noticeSecret: "SOUQAK_PAYMENT_NOTICE_SECRET" },
      make: (settings: PaymentTestSettings, origin) => invented<Payment>("payment")(settings, origin),
    } satisfies Block<Payment, PaymentTestSettings>,
    another: { needs: needs("SOUQAK_PAYMENT_KEY"), make: invented<Payment>("another") },
  },
  delivery: { test: { needs: needs("SOUQAK_DELIVERY_NOTICE_SECRET"), make: invented("delivery") } },
};

// The blocks are tried with the invented adapters and with the app's own (undefined). Only there does it show that a
// setting has another name in the app, or that a block has no adapter. Its test companies want an app on this computer.
const here = { SOUQAK_ORIGIN: "http://127.0.0.1:3200" };
const both = [["invented adapters", parts], ["the app's own adapters", undefined]] as const;

const blocks: { name: IntegrationName; state: State; env: Record<string, string> }[] = [
  { name: "storage", state: "connected", env: { SOUQAK_S3_ENDPOINT: "https://invented-1.example",
    SOUQAK_S3_REGION: "invented-2", SOUQAK_S3_BUCKET: "invented-3", SOUQAK_S3_KEY: "invented-4",
    SOUQAK_S3_SECRET: "invented-5" } },
  { name: "scanner", state: "connected", env: { SOUQAK_CLAMAV: "invented-1:3310" } },
  { name: "mail", state: "connected", env: { SOUQAK_SMTP_URL: "smtps://invented-1:invented-2@mail.example:465",
    SOUQAK_MAIL_FROM: "invented-3@souqak.invalid" } },
  { name: "sms", state: "test", env: { SOUQAK_SMS: "test", SOUQAK_SMS_URL: "http://invented-1:8025" } },
  { name: "payment", state: "test", env: { SOUQAK_PAYMENT: "test", SOUQAK_PAYMENT_URL: "http://invented-1:4000",
    SOUQAK_PAYMENT_KEY: "invented-2", SOUQAK_PAYMENT_NOTICE_SECRET: "invented-3" } },
  { name: "delivery", state: "test", env: { SOUQAK_DELIVERY: "test",
    SOUQAK_DELIVERY_NOTICE_SECRET: "invented-1".repeat(4) } },
  { name: "google", state: "connected", env: { SOUQAK_OIDC_GOOGLE_CLIENT_ID: "invented-1",
    SOUQAK_OIDC_GOOGLE_CLIENT_SECRET: "invented-2" } },
  { name: "apple", state: "connected", env: { SOUQAK_OIDC_APPLE_CLIENT_ID: "invented-1",
    SOUQAK_OIDC_APPLE_CLIENT_SECRET: "invented-2" } },
  { name: "map", state: "connected", env: { SOUQAK_MAP_TILES_URL: "https://invented-1.example/{z}/{x}/{y}.png",
    SOUQAK_MAP_ATTRIBUTION: "invented-2" } },
];

const off = { database: "off", storage: "off", scanner: "off", mail: "off", sms: "off", payment: "off",
  delivery: "off", google: "off", apple: "off", map: "off" };

/** Starting must fail, name one of these settings and repeat no value. */
function refuses(env: Env, settings: readonly string[], adapters?: Adapters) {
  assert.throws(() => readIntegrations(env, adapters), (error: Error & { code: string }) => {
    assert.ok(settings.includes(error.code), `${error.code} is not one of ${settings.join(", ")}`);
    assert.ok(error.message.startsWith(error.code + " "), error.message);
    assert.doesNotMatch(inspect(error), /invented/);
    return true;
  });
}

test("without settings everything is off", () => {
  // Compose passes an unset setting as an empty text.
  const empty = Object.fromEntries(blocks.flatMap(({ env }) => Object.keys(env)).map(name => [name, ""]));
  for (const env of [{}, empty, { ...empty, SOUQAK_CLAMAV: " " }]) {
    for (const adapters of [undefined, parts]) {
      const { files, mail, sms, payment, delivery, signIn, map, states } = readIntegrations(env, adapters);
      assert.deepEqual({ files, mail, sms, payment, signIn, tiles: map.tiles },
        { files: null, mail: null, sms: null, payment: null, signIn: [], tiles: null });
      assert.equal(delivery, simulatedShippingCompany);
      assert.deepEqual(states, off);
    }
  }
});

for (const [whose, adapters] of both) for (const { name, state, env } of blocks) {
  test(`${name}, ${whose}: a filled block opens it and nothing else`, () => {
    assert.deepEqual(readIntegrations({ ...here, ...env }, adapters).states, { ...off, [name]: state });
  });

  const settings = Object.keys(env);
  if (settings.length > 1) test(`${name}, ${whose}: a half-filled block stops the start`, () => {
    // Every choice of some settings but not all.
    for (let choice = 1; choice < 2 ** settings.length - 1; choice += 1) {
      const chosen = settings.filter((_, index) => choice & 2 ** index);
      const missing = settings.filter(setting => !chosen.includes(setting));
      const half = Object.fromEntries(chosen.map(setting => [setting, env[setting]!]));
      refuses({ ...here, ...half }, missing, adapters);
      refuses({ ...here, ...half, ...Object.fromEntries(missing.map(setting => [setting, ""])) }, missing, adapters);
    }
  });
}

test("a value with a space or a line end around it stops the start", () => {
  // The issuer is no part of what a block needs, but goes to the sign-in as it is.
  for (const env of [...blocks.map(block => block.env),
    { ...blocks[6]!.env, SOUQAK_OIDC_GOOGLE_ISSUER: "http://invented-3:4100" }]) {
    for (const [setting, value] of Object.entries(env))
      for (const wrong of [value + "\r\n", value + "\n", value + " ", " " + value, "\t" + value])
        refuses({ ...env, [setting]: wrong }, [setting], parts);
  }
});

test("all blocks together give every integration", () => {
  const env = Object.assign({ SOUQAK_DATABASE_URL: "postgres://invented.example/souqak",
    SOUQAK_ORIGIN: "https://souqak.example" }, ...blocks.map(block => block.env)) as Record<string, string>;
  const all = readIntegrations(env, parts);
  assert.deepEqual(all.files, { store: { name: "storage" }, scanner: { name: "scanner" } });
  assert.deepEqual([all.mail, all.sms, all.payment, all.delivery],
    [{ name: "mail" }, { name: "sms" }, { name: "payment" }, { name: "delivery" }]);
  assert.deepEqual(all.signIn, [
    { name: "google", issuer: "https://accounts.google.com", clientId: "invented-1", clientSecret: "invented-2",
      scopes: ["openid", "email", "profile"] },
    { name: "apple", issuer: "https://appleid.apple.com", clientId: "invented-1", clientSecret: "invented-2",
      scopes: ["openid", "email", "name"] },
  ]);
  assert.deepEqual(all.map.tiles, { url: env.SOUQAK_MAP_TILES_URL, attribution: "invented-2" });
  assert.equal(all.states.database, "connected");
  assert.deepEqual(got.storage, { origin: "https://souqak.example", settings: { endpoint: "https://invented-1.example",
    region: "invented-2", bucket: "invented-3", key: "invented-4", secret: "invented-5" } });
});

test("nobody can upload without both storage and scanner", () => {
  for (const block of blocks.slice(0, 2)) assert.equal(readIntegrations(block.env, parts).files, null, block.name);
});

test("a test company stops the start of an app that is not on this computer", () => {
  // There real people would wait for a code that only a test page shows, or pay with a card that does not exist. And
  // at the test company for signing in everybody chooses who they are.
  const mailpit = { SOUQAK_SMTP_URL: "smtp://mailpit:1025", SOUQAK_MAIL_FROM: "invented-1@souqak.invalid" };
  const companies = ["sms", "payment", "delivery"].map(name => blocks.find(block => block.name === name)!.env);
  // Any issuer but Google's or Apple's own is a test company, also one with https.
  const signIn = blocks.slice(6, 8).flatMap(({ name, env }) => ["http://sign-in:4100", "https://invented.example"]
    .map(issuer => ({ [`SOUQAK_OIDC_${name.toUpperCase()}_ISSUER`]: issuer, ...env })));
  assert.equal(signIn.length, 4);
  for (const env of [mailpit, ...companies, ...signIn]) {
    const setting = Object.keys(env)[0]!;
    assert.doesNotThrow(() => readIntegrations({ ...env, ...here }), setting);
    for (const origin of ["https://souqak.example", "http://127.invented.example", "http://invented-pc:3000", "https://invented-pc", ""])
      refuses({ ...env, SOUQAK_ORIGIN: origin }, [setting]);
    refuses(env, [setting]);
  }
  const typed = { ...blocks[6]!.env, SOUQAK_OIDC_GOOGLE_ISSUER: "https://accounts.google.com", SOUQAK_ORIGIN: "https://souqak.example" };
  assert.equal(readIntegrations(typed).states.google, "connected", "Google's own issuer, typed, is no test company");
});

test("a value that the adapter cannot use stops the start and is not repeated", () => {
  for (const [name, setting, value] of [
    ["storage", "SOUQAK_S3_ENDPOINT", "http://invented.example"], ["storage", "SOUQAK_S3_REGION", "invented 2"],
    ["scanner", "SOUQAK_CLAMAV", "invented-1"], ["mail", "SOUQAK_MAIL_FROM", "invented"],
    ["sms", "SOUQAK_SMS_URL", "http://invented.example"], ["payment", "SOUQAK_PAYMENT_URL", "http://invented.example"],
    ["delivery", "SOUQAK_DELIVERY_NOTICE_SECRET", "invented"],
  ] as const) refuses({ ...here, ...blocks.find(block => block.name === name)!.env, [setting]: value }, [setting]);
});

test("the settings that tools/start.mjs writes start the whole system", async () => {
  const { newSystem, settingsFrom } = await import("../tools/start.mjs" as string);
  const { states, files } = readIntegrations(settingsFrom(newSystem("invented", 3200))["app.env"]);
  assert.deepEqual(states, { database: "connected", storage: "connected", scanner: "connected", mail: "test", sms: "test",
    payment: "test", delivery: "test", google: "test", apple: "test", map: "off" });
  assert.notEqual(files, null);
});

test("a company that the app does not know stops the start", () => {
  for (const setting of ["SOUQAK_SMS", "SOUQAK_PAYMENT", "SOUQAK_DELIVERY"]) {
    refuses({ [setting]: "invented" }, [setting], parts);
    refuses({ [setting]: "toString" }, [setting], parts);
  }
});

test("each company has its own settings, and another setting with a similar name is none of them", () => {
  assert.equal(readIntegrations({ SOUQAK_PAYMENT: "another", SOUQAK_PAYMENT_KEY: "invented" }, parts).states.payment,
    "connected");
  assert.equal(readIntegrations({ SOUQAK_PAYMENTS_DATABASE_URL: "postgres://invented" }, parts).states.payment, "off");
  // How many SMS a person gets in a day is a rule of the outbox. A setting of the company still needs the company.
  assert.equal(readIntegrations({ SOUQAK_SMS_PER_DAY: "10" }).states.sms, "off");
  assert.throws(() => readIntegrations({ SOUQAK_SMS_PER_DAY: "10", SOUQAK_SMS_URL: "http://invented-1:8025" }),
    { code: "SOUQAK_SMS", message: "SOUQAK_SMS is missing, but SOUQAK_SMS_URL is set" });
});

test("a test version never calls itself connected", () => {
  const mail = (url: string) => readIntegrations({ SOUQAK_SMTP_URL: url, SOUQAK_MAIL_FROM: "a@souqak.invalid" }, parts);
  for (const url of ["smtp://mailpit:1025", "smtp://localhost:1025", "smtp://127.0.0.1:1025", "smtp://[::1]:1025"])
    assert.equal(mail(url).states.mail, "test", url);
  for (const url of ["smtp://mail.example:25", "smtp://127.mail.example:25", "smtp://[2001:db8::1]:25"])
    assert.equal(mail(url).states.mail, "connected", url);
  const google = readIntegrations({ ...here, ...blocks[6]!.env, SOUQAK_OIDC_GOOGLE_ISSUER: "http://sign-in:4100" });
  assert.equal(google.states.google, "test");
  assert.equal(google.signIn[0]!.issuer, "http://sign-in:4100");
});

test("a wrong address stops the start and is not repeated", () => {
  for (const url of ["invented", "https://invented:invented@mail.example", "smtp://invented:invented@:x"])
    refuses({ SOUQAK_SMTP_URL: url, SOUQAK_MAIL_FROM: "a@souqak.invalid" }, ["SOUQAK_SMTP_URL"], { ...parts,
      mail: { ...parts.mail, make: () => { throw new Error("The adapter must not see " + url); } } });
  for (const issuer of ["invented", "http://invented.example", "http://127.invented.example", "http://[2001:db8::1]"])
    refuses({ ...here, ...blocks[6]!.env, SOUQAK_OIDC_GOOGLE_ISSUER: issuer }, ["SOUQAK_OIDC_GOOGLE_ISSUER"]);
  refuses({ SOUQAK_OIDC_APPLE_ISSUER: "https://invented.example" }, ["SOUQAK_OIDC_APPLE_CLIENT_ID"]);
  refuses({ SOUQAK_MAP_TILES_URL: "http://invented.example", SOUQAK_MAP_ATTRIBUTION: "a" }, ["SOUQAK_MAP_TILES_URL"]);
});

test("a filled block without an adapter stops the start instead of looking connected", () => {
  const { make: _make, ...storage } = parts.storage;
  refuses(blocks[0]!.env, ["SOUQAK_S3_ENDPOINT"], { ...parts, storage });
  refuses(blocks[4]!.env, ["SOUQAK_PAYMENT"], { ...parts, payment: { test: { needs: parts.payment.test!.needs } } });
});

test("a call to a company ends in time, also when it does not hear its signal", { timeout: 5_000 }, async () => {
  let heard: AbortSignal | undefined;
  const deaf = (signal: AbortSignal) => { heard = signal; return new Promise<never>(() => {}); };
  await assert.rejects(within(100, deaf), { name: "TimeoutError" });
  assert.equal(heard?.aborted, true, "the connection can close");
  assert.equal(await within(1_000, async () => "invented"), "invented");
  await assert.rejects(within(1_000, async () => { throw new RangeError("invented"); }), RangeError);
});

test("a link to directions needs no key", () => {
  const { directions } = readIntegrations({}).map;
  assert.equal(directions({ lat: 24.7136, lng: 46.6753 }),
    "https://www.google.com/maps/dir/?api=1&destination=24.7136%2C46.6753");
  assert.equal(new URL(directions({ address: "شارع 1 & 2, الرياض" })).searchParams.get("destination"), "شارع 1 & 2, الرياض");
});

// For the type check only: it is red as soon as one of these may be left out.
// @ts-expect-error The company must hear when its page closes, or it takes money for an order that has ended.
({} as Omit<PaymentStart, "expiresAt">) satisfies PaymentStart;
// @ts-expect-error The company may have taken another currency than ours.
({} as Omit<RefundRequest, "currency">) satisfies RefundRequest;
// @ts-expect-error A refund that waits is asked about. Sent again much later, it could be paid twice.
({} as Omit<Payment, "lookRefund">) satisfies Payment;

test("every fetch of the server gives a redirect back and never follows it", () => {
  // Without the setting fetch follows, and a 307 takes the body along: the secret of a sign-in, or a code by SMS.
  // With "error" Node 24.10 loses the signal at a garbage collection, and a slow answer holds the call for good.
  const root = new URL("../", import.meta.url);
  const files = globSync(["lib/server/**/*.ts", "app/**/route.ts", "proxy.ts", "tools/*.{ts,mjs}"], { cwd: root });
  const calls = files.flatMap(file => readFileSync(new URL(file, root), "utf8").split(/\bfetch\(/).slice(1)
    .map(call => `${file}: fetch(${call.split(";")[0]}`));
  // Without this, a search that finds nothing would pass.
  assert.ok(calls.length);
  assert.deepEqual(calls.filter(call => !call.includes('redirect: "manual"')), []);
});
