// The places where other companies' services are connected. Server only.
//
// Each integration has one contract (a type below), one block of settings and one place for its adapter.
// A block without any setting is off. A half-filled block is an error that names the setting, never its value.
// It ends the worker at its start. The app reads its settings only when somebody asks, so it stays up: /api/health
// answers 503 and the log names the setting. An empty text counts as not set, because Compose passes unset
// settings that way.
//
//   storage    SOUQAK_S3_ENDPOINT, _REGION, _BUCKET, _KEY, _SECRET
//   scanner    SOUQAK_CLAMAV=host:port
//   mail       SOUQAK_SMTP_URL, SOUQAK_MAIL_FROM
//   sms        SOUQAK_SMS=<company>       and that company's SOUQAK_SMS_*
//   payment    SOUQAK_PAYMENT=<company>   and that company's SOUQAK_PAYMENT_*
//   delivery   SOUQAK_DELIVERY=<company>  and that company's SOUQAK_DELIVERY_*
//   google     SOUQAK_OIDC_GOOGLE_CLIENT_ID, _CLIENT_SECRET. Only for the test company also _ISSUER
//   apple      SOUQAK_OIDC_APPLE_CLIENT_ID, _CLIENT_SECRET. Only for the test company also _ISSUER
//   map        SOUQAK_MAP_TILES_URL, SOUQAK_MAP_ATTRIBUTION
//
// Read elsewhere: SOUQAK_DATABASE_URL (db.ts), SOUQAK_ORIGIN and SOUQAK_ADDRESS_HEADER (request.ts),
// SOUQAK_TWO_STEP_KEY (two-step.ts), SOUQAK_SMS_PER_DAY (outbox.ts), the two logins of the worker (worker-db.ts).
import type { FileServices, FileStore, VirusScanner } from "./file-store.ts";
import type { PaymentMethod } from "./orders.ts";
import { simulatedShippingCompany, type ShippingCompany } from "./shipping.ts";

// ---------------------------------------------------------------- Contracts
//
// The 10 second rule, for every company: a call ends within 10 seconds, connecting and signing in included, or
// rejects when the company gives no clear answer. That never means "not paid" or "not sent". Only Mail.send may
// take 45: a mail server can be slow, and no person waits for it. The worker counts on it, because the 5 messages
// of one round must fit into its 5 minutes. within() below keeps the time. Storage and scanner have their own
// limit, in file-store.ts.

/** off: no settings. test: nothing real happens, no mail arrives and no money moves. */
export type State = "off" | "test" | "connected";

export type IntegrationName =
  "database" | "storage" | "scanner" | "mail" | "sms" | "payment" | "delivery" | "google" | "apple" | "map";

export type Integrations = Readonly<{
  /** Null until both storage and scanner are set: a file that nobody scans could never be opened. */
  files: FileServices | null;
  mail: Mail | null;
  sms: Sms | null;
  payment: Payment | null;
  /** Never null. While the state is "off" or "test" it is the simulated company. */
  delivery: ShippingCompany;
  /** The companies to offer on the sign-in page. Empty when none is set. */
  signIn: readonly OpenId[];
  map: MapLink;
  states: Readonly<Record<IntegrationName, State>>;
}>;

export type MailMessage = Readonly<{ to: string; subject: string; text: string; html?: string }>;

export type Mail = Readonly<{
  /** Resolves when the mail server took it. Rejects otherwise, within 45 seconds. Never logs address or text. */
  send(message: MailMessage): Promise<void>;
  /** Whether the server takes mails now. Never rejects, and answers within 10 seconds. */
  ready(): Promise<boolean>;
}>;

/** The 10 second rule holds: without a clear answer the SMS may have been sent. */
export type Sms = Readonly<{
  /** `phone` with country code, such as +966500000000. Never logs the phone or the text. */
  send(phone: string, text: string): Promise<void>;
}>;

export type PaymentStart = Readonly<{
  purpose: "order" | "plan";
  /** The order, or the plan's bill. */
  subjectId: string;
  /** In halalas, a whole number above zero. */
  amountMinor: number;
  currency: "SAR";
  method: PaymentMethod;
  /** Where the shopper comes back to. That page only looks, it never decides. */
  returnUrl: string;
  /** Where the company sends its notices. */
  notifyUrl: string;
  /** The same key never starts a second payment. */
  key: string;
  /** The page takes no payment after this. A time such as 2026-12-25T10:12:00.000Z. */
  expiresAt: string;
}>;

/** What the company says about one payment. The caller compares amount and currency with its own. */
export type Notice = Readonly<{
  /** The company's name for the payment, as start() gave it. */
  reference: string;
  /**
   * failed and abandoned only when this payment can no longer succeed: the order ends and its stock is free.
   * A refused card while another can be tried is waiting. A page that ran out is abandoned.
   * A signed notice about something else, such as a refund, is waiting too.
   */
  result: "succeeded" | "failed" | "abandoned" | "waiting";
  amountMinor: number;
  /** Three capital letters, as the company sent them. It may be another one than ours. */
  currency: string;
  /** The same event always has the same id. Another result is another event, with an id of its own. */
  eventId: string;
}>;

export type RefundRequest = Readonly<{
  /** Of the payment. */
  reference: string;
  amountMinor: number;
  /** Three capital letters. */
  currency: string;
  /**
   * The same key never refunds twice, however much later it comes again. When the company forgets keys,
   * the adapter looks for the refund first.
   */
  key: string;
}>;

export type Refund = Readonly<{
  /** The company's name for the refund. */
  reference: string;
  state: "succeeded" | "failed" | "waiting";
}>;

/** The 10 second rule holds for every call: without a clear answer the payment may have succeeded. */
export type Payment = Readonly<{
  /** Also the {provider} in /api/payments/{provider}/notice. */
  name: string;
  /** `url` is the company's own pay page. We never see a card number. */
  start(payment: PaymentStart): Promise<Readonly<{ reference: string; url: string }>>;
  /** `raw` is the body exactly as it came. Null when the signature is wrong. */
  readNotice(headers: Headers, raw: Uint8Array): Promise<Notice | null>;
  /** Asks the company how a payment stands. */
  look(reference: string): Promise<Notice>;
  refund(refund: RefundRequest): Promise<Refund>;
  /** How a refund stands, by the name that refund() gave. Never sends one. */
  lookRefund(reference: string): Promise<Refund>;
}>;

/** One company for signing in. Pages get only `name`: clientSecret never leaves the server. */
export type OpenId = Readonly<{
  name: "google" | "apple";
  /** Compared letter by letter with `iss` in the token. */
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: readonly string[];
}>;

export type Place = Readonly<{ lat: number; lng: number }> | Readonly<{ address: string }>;

export type MapLink = Readonly<{
  /** A link that opens the way to a place. Needs no key. */
  directions(place: Place): string;
  /** The pictures of a map. The browser loads them, so a key in `url` is public. Null: show the link only. */
  tiles: Readonly<{ url: string; attribution: string }> | null;
}>;

// ---------------------------------------------------------------- What an adapter gets

export type Env = Readonly<Record<string, string | undefined>>;

/** S: the settings the adapter gets. `needs` says in which setting each one stands. All are needed. */
export type Block<T, S = Record<string, string>> = Readonly<{
  needs: Readonly<Record<keyof S, string>>;
  /**
   * Builds the adapter without calling anybody. Left out until it is written: filling the block is then an
   * error too. `origin` is SOUQAK_ORIGIN as typed. An error about a setting comes from wrongSetting().
   */
  make?(settings: S, origin: string | undefined): T;
}>;

/** By the name that stands in SOUQAK_SMS, SOUQAK_PAYMENT or SOUQAK_DELIVERY. "test" is the test version. */
export type Companies<T> = Readonly<Record<string, Block<T>>>;

export type StorageSettings = { endpoint: string; region: string; bucket: string; key: string; secret: string };
/** `address` is host:port. */
export type ScannerSettings = { address: string };
/** `url` is smtp:// or smtps:// with login and password in it. `from` is the sender. */
export type MailSettings = { url: string; from: string };
/** `url` is the page address of Mailpit, where the test version shows its messages. */
export type SmsTestSettings = { url: string };
/** `url` is the address of tools/test-payment-company.mjs. `noticeSecret` signs its notices. */
export type PaymentTestSettings = { url: string; key: string; noticeSecret: string };

// ---------------------------------------------------------------- The places for adapters
// One section for each task, with its own import, so that two tasks never change the same lines. The test versions
// of SMS, payment and delivery refuse an `origin` that is not this computer. An adapter may use what it imports
// from here only inside its functions: at the top of its file this file is not ready yet.

// Storage (T1.3)
import { createS3Store } from "./s3-store.ts";
const storage: Block<FileStore, StorageSettings> = {
  needs: { endpoint: "SOUQAK_S3_ENDPOINT", region: "SOUQAK_S3_REGION", bucket: "SOUQAK_S3_BUCKET",
    key: "SOUQAK_S3_KEY", secret: "SOUQAK_S3_SECRET" },
  make: settings => createS3Store(settings),
};

// Virus scanner (T1.3)
import { createClamav } from "./clamav.ts";
const scanner: Block<VirusScanner, ScannerSettings> = {
  needs: { address: "SOUQAK_CLAMAV" },
  make: settings => createClamav(settings),
};

// Mail (T1.4)
import { smtpMail } from "./mail.ts";
const mail: Block<Mail, MailSettings> = {
  needs: { url: "SOUQAK_SMTP_URL", from: "SOUQAK_MAIL_FROM" },
  make: smtpMail,
};

// SMS (T1.4). A real company is one more entry.
import { testSms } from "./sms.ts";
const sms: Companies<Sms> = {
  test: { needs: { url: "SOUQAK_SMS_URL" }, make: testSms } satisfies Block<Sms, SmsTestSettings>,
};

// Payment (T1.5). A real company is one more entry.
import { testPaymentCompany } from "./payments.ts";
const payment: Companies<Payment> = {
  test: {
    needs: { url: "SOUQAK_PAYMENT_URL", key: "SOUQAK_PAYMENT_KEY", noticeSecret: "SOUQAK_PAYMENT_NOTICE_SECRET" },
    make: testPaymentCompany,
  } satisfies Block<Payment, PaymentTestSettings>,
};

// Delivery (T1.6). A real company is one more entry.
import { testDeliveryCompany, type DeliveryTestSettings } from "./delivery.ts";
const delivery: Companies<ShippingCompany> = {
  test: { needs: { noticeSecret: "SOUQAK_DELIVERY_NOTICE_SECRET" }, make: testDeliveryCompany,
  } satisfies Block<ShippingCompany, DeliveryTestSettings>,
};

// Sign-in (T1.7) needs no adapter here: openid.ts works with the OpenId values themselves.
import { servedHere } from "./outbox.ts";
const signInCompanies = [
  { name: "google", prefix: "SOUQAK_OIDC_GOOGLE", issuer: "https://accounts.google.com",
    scopes: ["openid", "email", "profile"] },
  { name: "apple", prefix: "SOUQAK_OIDC_APPLE", issuer: "https://appleid.apple.com",
    scopes: ["openid", "email", "name"] },
] as const;

const adapters = { storage, scanner, mail, sms, payment, delivery };
export type Adapters = Readonly<typeof adapters>;

// ---------------------------------------------------------------- Reading the settings

/** An error about a setting. `problem` must never contain the value. */
export const wrongSetting = (setting: string, problem: string) =>
  Object.assign(new Error(`${setting} ${problem}`), { code: setting });

const isSet = (env: Env, setting: string) => Boolean(env[setting]?.trim());

/** Null when nothing is set. `others` belong to the block too, but are not handed over. */
function readBlock<S>(env: Env, needs: Readonly<Record<keyof S, string>>, others: readonly string[] = []): S | null {
  const entries = Object.entries<string>(needs);
  const names = entries.map(([, setting]) => setting);
  if (![...names, ...others].some(setting => isSet(env, setting))) return null;
  const missing = names.filter(setting => !isSet(env, setting));
  if (missing.length) throw wrongSetting(missing[0]!, `is missing. Set all of ${names.join(", ")}, or none`);
  // Nobody sees it, and the company would only say that the key is wrong. A PowerShell pipe adds a line end.
  const padded = [...names, ...others].find(setting => isSet(env, setting) && env[setting] !== env[setting]!.trim());
  if (padded) throw wrongSetting(padded, "begins or ends with a space or a line end");
  return Object.fromEntries(entries.map(([key, setting]) => [key, env[setting]])) as S;
}

function make<T, S>(block: Block<T, S>, settings: S, env: Env, setting: string): T {
  if (!block.make) throw wrongSetting(setting, "is set, but this version of the app cannot use it yet");
  return block.make(settings, env.SOUQAK_ORIGIN);
}

function readOne<T, S>(env: Env, block: Block<T, S>): T | null {
  const settings = readBlock<S>(env, block.needs);
  return settings && make(block, settings, env, Object.values<string>(block.needs)[0]!);
}

function readCompany<T>(env: Env, setting: string, companies: Companies<T>): { state: State; company: T | null } {
  if (!isSet(env, setting)) {
    // SOUQAK_SMS_PER_DAY is a rule of the outbox for every company, so it may stand there without one.
    const stray = Object.keys(env).find(name =>
      name.startsWith(setting + "_") && name !== "SOUQAK_SMS_PER_DAY" && isSet(env, name));
    if (stray) throw wrongSetting(setting, `is missing, but ${stray} is set`);
    return { state: "off", company: null };
  }
  const name = env[setting]!;
  if (!Object.hasOwn(companies, name)) {
    throw wrongSetting(setting, `must be one of: ${Object.keys(companies).join(", ")}`);
  }
  const block = companies[name]!;
  const settings = readBlock(env, block.needs, [setting]);
  return { state: name === "test" ? "test" : "connected", company: settings && make(block, settings, env, setting) };
}

/**
 * One call to a company, ended after `ms`, also when `call` does not hear its signal. Node's fetch can lose it: after
 * a garbage collection an answer that comes in slowly held a call for good (Node 24.10). Read all of it inside `call`.
 */
export function within<T>(ms: number, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const late = new DOMException("No answer in time", "TimeoutError");
      stop.abort(late);
      reject(late);
    }, ms);
    call(stop.signal).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Reads an address without ever repeating it: the error of `new URL` contains the text, password included. */
export function readAddress(setting: string, value: string, protocols: readonly string[]): URL {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url?.hostname || !protocols.includes(url.protocol)) {
    throw wrongSetting(setting, `must be an address that starts with ${protocols.map(p => p + "//").join(" or ")}`);
  }
  return url;
}

/**
 * This computer, or a neighbour in Compose such as "mailpit": a name without a dot, which only a private network
 * can answer. The same rule as in tools/migrate.mjs.
 */
export const isLocal = ({ hostname }: URL) => /^(?:127(?:\.\d+){3}|\[::1\]|[a-z][a-z0-9_-]*)$/i.test(hostname);

function readMail(env: Env, block: Block<Mail, MailSettings>): { state: State; mail: Mail | null } {
  const settings = readBlock<MailSettings>(env, block.needs);
  if (!settings) return { state: "off", mail: null };
  // Before the adapter gets it, whose own error could repeat the password.
  const address = readAddress(block.needs.url, settings.url, ["smtp:", "smtps:"]);
  return { state: isLocal(address) ? "test" : "connected", mail: make(block, settings, env, block.needs.url) };
}

function readSignIn(env: Env): OpenId[] {
  return signInCompanies.flatMap(({ name, prefix, issuer, scopes }) => {
    const other = prefix + "_ISSUER";
    const client = readBlock<{ clientId: string; clientSecret: string }>(env,
      { clientId: prefix + "_CLIENT_ID", clientSecret: prefix + "_CLIENT_SECRET" }, [other]);
    if (!client) return [];
    if (!isSet(env, other)) return [{ name, issuer, ...client, scopes }];
    const address = readAddress(other, env[other]!, ["https:", "http:"]);
    if (address.protocol === "http:" && !isLocal(address)) throw wrongSetting(other, "must start with https://");
    // This company says who somebody is, and at the test company everybody chooses. Any other issuer counts as one.
    if (env[other] !== issuer && !servedHere(env.SOUQAK_ORIGIN)) {
      throw wrongSetting(other, "can be a test company only while SOUQAK_ORIGIN is this computer");
    }
    return [{ name, issuer: env[other]!, ...client, scopes }];
  });
}

function readTiles(env: Env): MapLink["tiles"] {
  const tiles = readBlock<{ url: string; attribution: string }>(env,
    { url: "SOUQAK_MAP_TILES_URL", attribution: "SOUQAK_MAP_ATTRIBUTION" });
  if (tiles) readAddress("SOUQAK_MAP_TILES_URL", tiles.url, ["https:"]);
  return tiles;
}

const directions = (place: Place) => "https://www.google.com/maps/dir/?" + new URLSearchParams({
  api: "1", destination: "address" in place ? place.address : `${place.lat},${place.lng}`,
});

/** Throws on a half-filled block. The worker asks at its start, the app at its first request. `parts` is for tests. */
export function readIntegrations(env: Env, parts: Adapters = adapters): Integrations {
  const store = readOne(env, parts.storage);
  const virusScanner = readOne(env, parts.scanner);
  const mailbox = readMail(env, parts.mail);
  const texts = readCompany(env, "SOUQAK_SMS", parts.sms);
  const payments = readCompany(env, "SOUQAK_PAYMENT", parts.payment);
  const shipping = readCompany(env, "SOUQAK_DELIVERY", parts.delivery);
  const signIn = readSignIn(env);
  const tiles = readTiles(env);
  const signInState = (name: OpenId["name"]): State => {
    if (!signIn.some(company => company.name === name)) return "off";
    // Google and Apple have one issuer each. Another one is the test company.
    const { issuer } = signInCompanies.find(company => company.name === name)!;
    return signIn.some(company => company.issuer === issuer) ? "connected" : "test";
  };
  return {
    files: store && virusScanner && { store, scanner: virusScanner },
    mail: mailbox.mail,
    sms: texts.company,
    payment: payments.company,
    delivery: shipping.company ?? simulatedShippingCompany,
    signIn,
    map: { directions, tiles },
    states: {
      database: isSet(env, "SOUQAK_DATABASE_URL") ? "connected" : "off",
      storage: store ? "connected" : "off",
      scanner: virusScanner ? "connected" : "off",
      mail: mailbox.state,
      sms: texts.state,
      payment: payments.state,
      delivery: shipping.state,
      google: signInState("google"),
      apple: signInState("apple"),
      map: tiles ? "connected" : "off",
    },
  };
}

// One for the whole process, because Next can load this file twice.
const shared = globalThis as typeof globalThis & { souqakIntegrations?: Integrations };
export const integrations = () => shared.souqakIntegrations ??= readIntegrations(process.env);
