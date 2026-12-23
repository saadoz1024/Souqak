// Product reviews: a shopper who received a product rates it, the store answers once, Souqak's staff can hide
// one, and everybody reads. Server only. Who may write and how the average is counted live in
// db/migrations/2026-12-24-15-coupons-reviews.sql. Buyer photos are uploaded through the file routes, with the
// purpose "review-picture". Reading, writing and voting stay closed until SOUQAK_PUBLIC_STORES is on.
import { permits, shopperPermits, staffPermits } from "../membership.ts";
import {
  ask, invalid, isId, no, oneOf, optional, pages, readFields, revision, serve, text, wholeText, whole,
  type Rule,
} from "./coupons-reviews-http.ts";
import { closed } from "./access-switches.ts";
import type { Query } from "./db.ts";
import type { Member, Person, Staff, Who } from "./request.ts";
import { refuse, type Result } from "./route.ts";

export type Review = {
  id: string;
  stars: number;
  /** Null: stars only. */
  text: string | null;
  language: "ar" | "en" | null;
  /** The option that was bought, such as a colour and size. Null for a product without options. */
  optionAr: string | null;
  optionEn: string | null;
  writtenAt: string;
  editedAt: string | null;
  answer: { text: string; language: "ar" | "en"; at: string } | null;
  helpful: number;
  notHelpful: number;
  /** The reader's own choice. */
  vote: boolean | null;
  revision: string;
  /** Null: the screen says "Verified buyer". */
  name: string | null;
  photos: { id: string; width: number; height: number }[];
};

export type OwnReview = Review & { hiddenReason: string | null; editableUntil: string; files: unknown[] };

export type Reviews = {
  /** Over every rating of the product, whatever is filtered. Null while there is none. */
  average: number | null;
  ratings: number;
  /** Ratings that have text. Only these are in the list. */
  reviews: number;
  stars: Record<"1" | "2" | "3" | "4" | "5", number>;
  page: number;
  size: number;
  total: number;
  list: Review[];
  /** Null for a guest. */
  mine: { review: OwnReview | null; mayWrite: boolean } | null;
};

const stars = whole(1, 5);
const words = optional(text(2000, { lines: true }));
// The order is the author's, so this is not idList, which sorts.
const photos: Rule<string[]> = value => Array.isArray(value) && value.length <= 5 && value.every(isId)
  && new Set(value).size === value.length ? { value } : { error: "invalid" };

/** `query` is the signed-in person's, or the guest's. */
export async function listReviews(query: Query, slug: string, input: unknown): Promise<Result<Reviews>> {
  const off = closed("stores");
  if (off) return off;
  const read = readFields(input, {
    stars: optional(wholeText(1, 5)), sort: optional(oneOf("newest", "highest", "lowest", "helpful")), ...pages,
  });
  if (read.fields) return invalid(read.fields);
  if (!isId(slug)) return no("missing");
  const { stars: wanted, sort = "newest", page = 1, size = 10 } = read.values;
  return ask(query, "SELECT souqak.list_reviews($1,$2::int,$3,$4::int,$5::int) AS answer",
    [slug, wanted ?? null, sort, page, size]);
}

/** One for each person and product, after the product was received. */
export async function writeReview(person: Person, slug: string, input: unknown): Promise<Result<{ review: OwnReview }>> {
  const off = closed("stores");
  if (off) return off;
  const read = readFields(input, { stars, text: words, photos: optional(photos) });
  if (read.fields) return invalid(read.fields);
  if (!shopperPermits(person.accountId, "shopper.review.write")) return no("denied");
  if (!isId(slug)) return no("missing");
  return ask(person.query, "SELECT souqak.write_review($1,$2::int,$3,$4::text[]) AS answer",
    [slug, read.values.stars, read.values.text ?? null, read.values.photos ?? null]);
}

/** The author's own side: `edit` changes stars and text, `vote` says whether another person's review helped.
 * A vote without `helpful` is taken back. */
export async function changeReview(person: Person, id: unknown, input: unknown):
  Promise<Result<{ review: Review | OwnReview }>> {
  const off = closed("stores");
  if (off) return off;
  const action = readFields({ action: (input as { action?: unknown } | null)?.action }, { action: oneOf("edit", "vote") });
  if (action.fields) return invalid(action.fields);
  if (action.values.action === "vote") {
    const read = readFields(input, { action: oneOf("vote"), helpful: optional<boolean>(value =>
      typeof value === "boolean" ? { value } : { error: "invalid" }) });
    if (read.fields) return invalid(read.fields);
    if (!shopperPermits(person.accountId, "shopper.review.vote")) return no("denied");
    if (!isId(id)) return no("missing");
    return ask(person.query, "SELECT souqak.vote_on_review($1,$2::boolean) AS answer", [id, read.values.helpful ?? null]);
  }
  const read = readFields(input, { action: oneOf("edit"), revision, stars, text: words });
  if (read.fields) return invalid(read.fields);
  if (!shopperPermits(person.accountId, "shopper.review.write")) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(person.query, "SELECT souqak.edit_review($1,$2::bigint,$3::int,$4) AS answer",
    [id, read.values.revision, read.values.stars, read.values.text ?? null]);
}

function may(member: Member) {
  const session = { userId: member.accountId, merchantId: member.merchantId };
  return permits(session, member.memberships, "vendor.review.answer", member.merchantId);
}

type Page = { reviews: (Review & { product: unknown; hiddenReason: string | null })[]; total: number; page: number; size: number };

export async function listStoreReviews(member: Member, input: unknown): Promise<Result<Page>> {
  const read = readFields(input, { state: optional(oneOf("waiting", "answered")), ...pages });
  if (read.fields) return invalid(read.fields);
  if (!may(member)) return no("denied");
  const { state, page = 1, size = 10 } = read.values;
  return ask(member.query, "SELECT souqak.list_store_reviews($1,$2::int,$3::int) AS answer", [state ?? null, page, size]);
}

/** Once. `revision` is the version that was read, so an answer never lands under changed words. */
export async function answerReview(member: Member, id: unknown, input: unknown): Promise<Result<{ review: Review }>> {
  const read = readFields(input, { revision, text: text(2000, { lines: true }) });
  if (read.fields) return invalid(read.fields);
  if (!may(member)) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(member.query, "SELECT souqak.answer_review($1,$2::bigint,$3) AS answer",
    [id, read.values.revision, read.values.text]);
}

const moderates = (staff: Staff) => staffPermits(staff.granted, "staff.review.hide");

export async function listAllReviews(staff: Staff, input: unknown): Promise<Result<Page>> {
  const read = readFields(input, { state: optional(oneOf("waiting", "answered", "hidden")), ...pages });
  if (read.fields) return invalid(read.fields);
  if (!moderates(staff)) return no("denied");
  const { state, page = 1, size = 10 } = read.values;
  return ask(staff.query, "SELECT souqak.list_all_reviews($1,$2::int,$3::int) AS answer", [state ?? null, page, size]);
}

export async function readReview(staff: Staff, id: unknown): Promise<Result<{ review: unknown; history: unknown[] }>> {
  if (!moderates(staff)) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(staff.query, "SELECT souqak.read_review($1) AS answer", [id]);
}

/** `hide` with a reason, or `show` again. */
export async function moderateReview(staff: Staff, id: unknown, input: unknown): Promise<Result<{ review: unknown }>> {
  const read = readFields(input, { action: oneOf("hide", "show"), revision, reason: optional(text(500)) });
  if (read.fields) return invalid(read.fields);
  const { action, reason } = read.values;
  if ((action === "hide") !== (reason !== undefined))
    return invalid({ reason: action === "hide" ? "required" : "not_supported" });
  if (!moderates(staff)) return no("denied");
  if (!isId(id)) return no("missing");
  return ask(staff.query, "SELECT souqak.hide_review($1,$2::bigint,$3) AS answer",
    [id, read.values.revision, reason ?? null]);
}

/** Read by everybody, written by a signed-in buyer. */
export function createProductReviews(resolve: Who["person"], guest: Query, origin: string) {
  return (request: Request, slug: string) => request.method === "GET" || request.method === "HEAD"
    ? serve(request, origin, ["GET", "POST"], async headers => (await resolve(headers))?.query ?? guest,
      (query, input) => listReviews(query, slug, input))
    : serve(request, origin, ["GET", "POST"], resolve, (person, input) => writeReview(person, slug, input),
      { created: true });
}

export function createShopperReview(resolve: Who["person"], origin: string) {
  return (request: Request, id: string) => serve(request, origin, ["POST"], resolve,
    (person, input) => changeReview(person, id, input));
}

/** Without `id`: the store's list. With it: its answer. */
export function createVendorReviews(resolve: Who["member"], origin: string) {
  return async (request: Request, store: string, id?: string) => !isId(store) ? refuse(404, "missing")
    : serve(request, origin, [id === undefined ? "GET" : "POST"], headers => resolve(headers, store),
      (member, input) => id === undefined ? listStoreReviews(member, input) : answerReview(member, id, input));
}

/** Without `id`: every review. With it: one, its history, hide and show. */
export function createStaffReviews(resolve: Who["staff"], origin: string) {
  return (request: Request, id?: string) => serve(request, origin, id === undefined ? ["GET"] : ["GET", "POST"], resolve,
    (staff, input) => {
      if (id === undefined) return listAllReviews(staff, input);
      return request.method === "GET" ? readReview(staff, id) : moderateReview(staff, id, input);
    });
}
