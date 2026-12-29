// Chats (V036, S008, I006) as the browser sees them: the address of the page, the calls and what the person reads.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { SavedFile } from "./server/files.ts";
import type { Conversation, List, Message, Opening, OtherSide, Page, Sent, Subject } from "./server/messages.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];

/** For whom the page writes: the account it was drawn for, and the business it speaks for. */
export type Desk = { account: string; business: string };

// ---------------------------------------------------------------- The address

export const shows = ["all", "unread", "favorite"] as const;
export type Show = typeof shows[number];
export type About = Pick<Subject, "kind" | "id">;
/** `about`: opened from a button of another page, about a quote for example. The first message starts that chat. */
export type ChatAddress = { show: Show; find: string; chat: string; about: About | null; /** Only when the address itself names the language. */ lang?: Locale };

export function readAddress(params: URLSearchParams): ChatAddress {
  const kind = params.get("about") ?? "", id = params.get("id") ?? "", chat = params.get("chat") ?? "", lang = params.get("lang");
  return {
    show: shows.find(show => show === params.get("show")) ?? "all",
    // The server refuses control characters and half a sign.
    find: (params.get("find") ?? "").slice(0, 100).replace(/[\p{Cc}\p{Cs}]/gu, " ").trim(),
    // It becomes a part of the addresses that are asked, so nothing else may stand in it.
    chat: /^[\w-]{1,64}$/.test(chat) ? chat : "",
    about: kind && id ? { kind, id } : null,
    ...((lang === "ar" || lang === "en") && { lang }),
  };
}

/** What is not chosen stays out, so that the same page always has the same address. */
export function chatAddress(path: string, store: string, { show, find, chat, about, lang }: ChatAddress, change: Partial<ChatAddress> = {}): string {
  const next = { show, find, chat, about, ...change }, params = new URLSearchParams({ store });
  if (lang) params.set("lang", lang);
  if (next.show !== "all") params.set("show", next.show);
  if (next.find) params.set("find", next.find);
  if (next.chat) params.set("chat", next.chat);
  else if (next.about) { params.set("about", next.about.kind); params.set("id", next.about.id); }
  return path + "?" + params;
}

// ---------------------------------------------------------------- The calls

const refusals = ["messages_closed", "signed_out", "other_account", "denied", "missing", "closed", "conflict", "invalid"] as const;
/** `lost`: nobody knows whether it was saved. `failed`: nothing was saved, or nothing could be read. */
export type Problem = typeof refusals[number] | "lost" | "failed";
export type Got<T> = { value: T; problem?: undefined } | { value?: undefined; problem: Problem; fields?: Record<string, string> };

type Answer = { status: number; body: Record<string, unknown> };
type Asked = { query?: Record<string, string | undefined>; method?: string; input?: unknown; file?: Blob; headers?: Record<string, string>; limit?: number };

async function call(send: Send, account: string, path: string, { query = {}, method = "GET", input, file, headers, limit = 20_000 }: Asked): Promise<Answer | null> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) if (value) params.set(name, value);
  try {
    const response = await send(path + "?" + params, {
      method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(limit),
      headers: { ...forAccount(account), ...(input !== undefined && { "Content-Type": "application/json" }), ...headers },
      ...(input !== undefined && { body: JSON.stringify(input) }), ...(file && { body: file }),
    });
    const body = await response.json();
    return body && typeof body === "object" ? { status: response.status, body } : null;
  } catch {
    // No answer, or one that is not ours.
    return null;
  }
}

/** `lost` is what no answer means here: for something read it is only `failed`. */
function take<T>(answer: Answer | null, fits: (result: Partial<T>) => boolean, lost: "lost" | "failed"): Got<T> {
  if (!answer) return { problem: lost };
  const { result, error, fields } = answer.body as { result?: Partial<T> | null; error?: unknown; fields?: Record<string, string> };
  // A 200 that does not look like it is not our server's answer, as from the sign-in page of a hotel.
  if (answer.status < 300) return result && fits(result) ? { value: result as T } : { problem: lost };
  const problem = refusals.find(code => code === error);
  if (problem) return { problem, ...(fields && { fields }) };
  // Our server says itself that nothing was saved. From a proxy (502, 504) nobody knows.
  return { problem: error === "unavailable" || answer.status < 500 ? "failed" : lost };
}

const messages = "/api/messages";
const isPage = (page: Partial<Page>) => Array.isArray(page.messages) && !!page.conversation;

export const listChats = async ({ account, business }: Desk, { show, find, before }: { show: Show; find: string; before?: string }, send: Send = fetch): Promise<Got<List>> =>
  take(await call(send, account, messages, { query: { business, show, find, before } }), list => Array.isArray(list.conversations) && !!list.counts, "failed");

/** The newest messages, those `before` a number, everything new `after` one, or those that say `find`. */
export const readChat = async ({ account, business }: Desk, chat: string, { before, after, find }: { before?: number; after?: number; find?: string } = {}, send: Send = fetch): Promise<Got<Page>> =>
  take(await call(send, account, `${messages}/${chat}`, { query: { business, before: before?.toString(), after: after?.toString(), find } }), isPage, "failed");

export const lookUpChat = async ({ account, business }: Desk, { kind, id }: About, send: Send = fetch): Promise<Got<Opening>> =>
  take(await call(send, account, messages, { query: { business, kind, id } }), opening => !!opening.subject && !!opening.counterparty, "failed");

/** `key` belongs to this one message, so that a second try after a lost answer never sends it twice. */
export type Letter = { key: string; text: string; files: string[] };
export async function sendLetter({ account, business }: Desk, to: { chat: string } | { about: About }, letter: Letter, send: Send = fetch): Promise<Got<Sent>> {
  const chat = "chat" in to;
  return take(await call(send, account, chat ? `${messages}/${to.chat}` : messages, {
    query: { business }, method: "POST", input: { ...letter, ...(!chat && { subject: { kind: to.about.kind, id: to.about.id } }) },
  }), sent => typeof sent.conversation === "string" && !!sent.message, "lost");
}

export const markChat = async ({ account, business }: Desk, chat: string, mark: { read?: number; favorite?: boolean; typing?: boolean }, send: Send = fetch): Promise<Got<object>> =>
  take(await call(send, account, `${messages}/${chat}`, { query: { business }, method: "PATCH", input: mark }), () => true, "lost");

// ---------------------------------------------------------------- Files

export type Attachment = Pick<SavedFile, "id" | "name" | "mediaType" | "bytes" | "scan" | "revision">;
export type Limits = { mediaTypes: string[]; maxBytes: number; maxFiles: number | null };
const drafts = "/api/files/mine/message-attachment";

/** The server hands on what the files piece says about each file. */
export const filesOf = ({ files }: Pick<Message, "files">) => files as unknown as Attachment[];
export const fileAddress = ({ business }: Desk, { id }: Pick<Attachment, "id">) => `/api/files/${id}?as=${business}`;
export const isPicture = ({ mediaType }: Pick<Attachment, "mediaType">) => mediaType.startsWith("image/");

/** `open` is false while no storage and no virus scanner are connected: then nobody can send a file. */
export const readFileRules = async ({ account, business }: Desk, send: Send = fetch): Promise<Got<{ open: boolean; limits: Limits }>> =>
  take(await call(send, account, drafts, { query: { as: business } }), rules => typeof rules.open === "boolean" && Array.isArray(rules.limits?.mediaTypes), "failed");

const fileRefusals = ["closed", "busy", "full", "denied", "signed_out", "other_account"] as const;
const misfits = ["too_large", "wrong_type", "incomplete"] as const;
export type FileProblem = typeof fileRefusals[number] | typeof misfits[number] | "empty" | "failed";

/** What can be said before anything is sent. The server looks again, into the content too. */
export function misfit({ size, type }: Pick<File, "size" | "type">, { mediaTypes, maxBytes }: Limits): FileProblem | null {
  if (type && !mediaTypes.includes(type)) return "wrong_type";
  return size > maxBytes ? "too_large" : size ? null : "empty";
}

/** With the same `key` again it never becomes a second file, so a lost answer may simply be tried once more. */
export async function uploadFile({ account, business }: Desk, key: string, file: File, send: Send = fetch): Promise<{ file: Attachment } | { problem: FileProblem }> {
  // The server gives up on the body after 5 minutes.
  const answer = await call(send, account, drafts, { query: { as: business }, method: "POST", file, limit: 6 * 60_000,
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key } });
  const { result, error, fields } = (answer?.body ?? {}) as { result?: Partial<SavedFile> | null; error?: unknown; fields?: Record<string, string> };
  if (answer && answer.status < 300 && typeof result?.id === "string") return { file: result as Attachment };
  return { problem: misfits.find(code => code === fields?.file) ?? fileRefusals.find(code => code === error) ?? "failed" };
}

/** A file that is not sent after all. If it fails the server deletes the draft later by itself. */
export const dropFile = async ({ account, business }: Desk, { id, revision }: Pick<Attachment, "id" | "revision">, send: Send = fetch) =>
  void await call(send, account, `/api/files/${id}`, { query: { as: business, revision }, method: "DELETE" });

// ---------------------------------------------------------------- What is known

/** The newer answer wins, because the state of a file changes after its message was read. */
export function merge(known: readonly Message[], fresh: readonly Message[]): Message[] {
  const all = new Map(known.map(message => [message.number, message]));
  for (const message of fresh) all.set(message.number, message);
  return [...all.values()].sort((a, b) => a.number - b.number);
}

/** Whether a file is still with the virus scanner. Its message must be read again until it is not. */
export const isWaiting = (message: Pick<Message, "files">) => filesOf(message).some(({ scan }) => scan === "waiting");

/** The list after something happened in one chat. A chat that is new to the list comes in at the top. */
export function touch(chats: readonly Conversation[], chat: Conversation): Conversation[] {
  const old = chats.find(({ id }) => id === chat.id);
  if (old && old.last.at === chat.last.at) return chats.map(one => one === old ? chat : one);
  return [chat, ...chats.filter(one => one !== old)];
}

/** The first page of the list, read again. What was loaded after it stays, and so does the chat that is `open`, although it may no
 * longer fit, such as one that is read now in the list of the unread ones. */
export function renew(known: List, fresh: List, open: string): List {
  const end = fresh.conversations.at(-1), there = new Set(fresh.conversations.map(({ id }) => id));
  const rest = known.conversations.filter(({ id }) => !there.has(id));
  // Several chats can have the same time as the last one of the page, and then the ones after it are older too.
  const older = fresh.next && end ? rest.filter(({ last }) => last.at <= end.last.at) : [];
  const stays = rest.filter(chat => chat.id === open && !older.includes(chat));
  const conversations = [...fresh.conversations, ...older, ...stays].sort((a, b) => a.last.at < b.last.at ? 1 : a.last.at > b.last.at ? -1 : 0);
  return { ...fresh, conversations, next: older.length ? known.next : fresh.next };
}

// ---------------------------------------------------------------- Words

const say = (lang: Locale, [ar, en]: Words) => lang === "ar" ? ar : en;

/** One language is enough for a name. The other one is shown as it is, never translated. */
export const nameOf = ({ name, kind }: OtherSide, lang: Locale): string => name?.[lang] ?? name?.[lang === "ar" ? "en" : "ar"]
  ?? say(lang, kind === "person" ? ["عميل", "Customer"] : ["منشأة", "Business"]);

const kinds: Record<string, Words> = {
  product: ["منتج", "Product"], store: ["المتجر", "The store"], directory: ["دليل الأعمال", "Business directory"],
  quote: ["عرض سعر", "Quote"], manufacturing: ["طلب تصنيع", "Manufacturing request"], investment: ["الاستثمار", "Investment"],
};
/** What the chat is about. A language that the title does not have is null or an empty text. A kind that this page does not know says nothing. */
export const subjectWords = ({ kind, title }: Subject, lang: Locale): string =>
  title?.[lang] || title?.[lang === "ar" ? "en" : "ar"] || (kinds[kind] ? say(lang, kinds[kind]) : "");

const counted = (count: number, lang: Locale, [one, two, few, many]: readonly [string, string, string, string], en: Words) => {
  if (lang === "en") return count === 1 ? en[0] : `${count} ${en[1]}`;
  const rest = count % 100;
  return count === 1 ? one : count === 2 ? two : `${count} ${rest >= 3 && rest <= 10 ? few : many}`;
};
export const filesWords = (count: number, lang: Locale) => counted(count, lang, ["ملف واحد", "ملفان", "ملفات", "ملفًا"], ["1 file", "files"]);
/** Under the title of the page. */
export const unreadWords = (count: number, lang: Locale) => !count ? say(lang, ["لا رسائل غير مقروءة", "No unread messages"])
  : lang === "ar" ? `لديك ${counted(count, lang, ["رسالة واحدة غير مقروءة", "رسالتان غير مقروءتين", "رسائل غير مقروءة", "رسالة غير مقروءة"], ["", ""])}`
    : count === 1 ? "You have 1 unread message" : `You have ${count} unread messages`;

/** The last message in the list. The server shortens it. */
export const lastWords = ({ text, files }: Conversation["last"], lang: Locale) => text || filesWords(files, lang);

const zone = "Asia/Riyadh";
const dayOf = (at: string | number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(at));
/** "10:32" today, otherwise with the day, and with the year when it is another one. */
export function timeWords(at: string, now: number, lang: Locale): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
  const day = dayOf(at), today = dayOf(now);
  if (day === today) return time;
  if (day === dayOf(now - 86_400_000)) return say(lang, [`أمس ${time}`, `Yesterday ${time}`]);
  const date = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    timeZone: zone, day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) }).format(new Date(at));
  return `${date} ${time}`;
}

/** "2.4 MB". The units of a file are written the same way in both languages. */
export const sizeWords = (bytes: number) => bytes >= 1_048_576 ? `${Number((bytes / 1_048_576).toFixed(1))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** What stands beside a file that cannot be opened. Null: it can. */
export const scanWords = ({ scan }: Pick<Attachment, "scan">, lang: Locale): string | null => scan === "clean" ? null
  : say(lang, scan === "waiting" ? ["يُفحص الآن من الفيروسات", "Being checked for viruses"] : ["أوقفه فحص الفيروسات، ولا يمكن فتحه", "Stopped by the virus check. It cannot be opened"]);

const problems: Record<Problem, Words> = {
  messages_closed: ["الرسائل غير متاحة هنا بعد.", "Messages are not available here yet."],
  signed_out: ["انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again."],
  other_account: ["سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."],
  denied: ["ليست لديك صلاحية لذلك. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the owner of the store for it."],
  missing: ["لم تعد هذه المحادثة متاحة لك.", "This chat is no longer available to you."],
  closed: ["أُغلقت هذه المحادثة. يمكنك قراءتها فقط.", "This chat is closed. You can only read it."],
  conflict: ["أُرسلت هذه الرسالة من قبل بنص آخر. راجع المحادثة.", "This message was sent before with other words. Look at the chat."],
  invalid: ["تعذّر إرسال هذه الرسالة كما هي. راجع النص والملفات.", "This message cannot be sent as it is. Check the text and the files."],
  lost: ["انقطع الاتصال، ولا نعرف هل وصلت رسالتك. حاول مرة أخرى، ولن تُرسل مرتين.", "The connection broke, and we do not know whether your message arrived. Try again: it is never sent twice."],
  failed: ["تعذّر ذلك الآن. حاول مرة أخرى.", "This did not work just now. Try again."],
};
/** `fields`: what the server says about the message itself. */
export function problemWords(problem: Problem, lang: Locale, fields: Record<string, string> = {}): string {
  if (problem === "invalid" && fields.text === "too_long") return say(lang, ["الرسالة أطول من 4000 حرف. قصّرها أو أرسلها على جزأين.", "The message is longer than 4000 characters. Shorten it or send it in two parts."]);
  if (problem === "invalid" && fields.files === "refused") return say(lang, ["أوقف فحص الفيروسات أحد الملفات. أزله ثم أرسل.", "The virus check stopped one of the files. Remove it, then send."]);
  if (problem === "invalid" && fields.files === "missing") return say(lang, ["لم يعد أحد الملفات موجودًا. أزله وأضفه من جديد.", "One of the files is no longer there. Remove it and add it again."]);
  if (problem === "invalid" && fields.files === "full") return say(lang, ["امتلأت مساحة ملفاتك. أرسل الرسالة دون ملفات.", "Your space for files is full. Send the message without files."]);
  return say(lang, problems[problem]);
}

export function fileWords(problem: FileProblem, lang: Locale, { maxBytes }: Pick<Limits, "maxBytes">): string {
  const words: Record<FileProblem, Words> = {
    closed: ["لا يمكن إرسال الملفات هنا بعد.", "Files cannot be sent here yet."],
    busy: ["تُرفع ملفات كثيرة الآن. حاول بعد لحظات.", "Many files are being uploaded right now. Try again in a moment."],
    full: ["امتلأت مساحة ملفاتك.", "Your space for files is full."],
    denied: problems.denied, signed_out: problems.signed_out, other_account: problems.other_account,
    too_large: [`الملف أكبر من ${sizeWords(maxBytes)}.`, `The file is larger than ${sizeWords(maxBytes)}.`],
    wrong_type: ["يمكن إرسال ملفات PDF وصور JPG وPNG وGIF فقط.", "Only PDF files and JPG, PNG or GIF pictures can be sent."],
    incomplete: ["لم يصل الملف كاملًا. حاول مرة أخرى.", "The file did not arrive whole. Try again."],
    empty: ["هذا الملف فارغ.", "This file is empty."],
    failed: ["تعذّر رفع الملف الآن. حاول مرة أخرى.", "The file could not be uploaded just now. Try again."],
  };
  return say(lang, words[problem]);
}
