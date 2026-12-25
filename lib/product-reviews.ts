// What the reviews on a product page show and do, W024. The server's side is lib/server/reviews.ts.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { OwnReview, Review, Reviews } from "./server/reviews.ts";
import { ask } from "./store-page.ts";

export const reviewSorts = ["newest", "highest", "lowest", "helpful"] as const;
/** Which reviews are in the list. `stars` null: every score. */
export type Asked = { stars: number | null; sort: typeof reviewSorts[number]; page: number };
export const firstAsked: Asked = { stars: null, sort: "newest", page: 1 };

const problems = ["signed_out", "other_account", "denied", "missing", "own", "not_received", "exists", "stale", "hidden",
  "closed", "stores_closed"] as const;
export type ReviewProblem = typeof problems[number] | "failed" | "unconfirmed";
type Send = typeof fetch;

const known = (code: string | undefined) => problems.find(one => one === code);

/** The scores and one page of the list. `account` null: the page was drawn for a guest. */
export async function readReviews(account: string | null, slug: string, { stars, sort, page }: Asked, send: Send = fetch):
  Promise<Reviews | { problem: ReviewProblem }> {
  const query = new URLSearchParams({ sort, page: String(page) });
  if (stars) query.set("stars", String(stars));
  const answer = await ask(send, `/api/reviews/${encodeURIComponent(slug)}?${query}`, account ? { headers: forAccount(account) } : {});
  if (answer?.status !== 200 || !answer.result) return { problem: known(answer?.error) ?? "failed" };
  const reviews = answer.result as Reviews;
  // Somebody may have signed in on another tab. A page drawn for a guest shows nothing of theirs.
  return account ? reviews : { ...reviews, mine: null, list: reviews.list.map(review => ({ ...review, vote: null })) };
}

/** Writes the person's review, or changes the one they have. After a lost answer it looks at what the server holds: a saved
 * review is never sent twice, and one that was not saved is never shown as saved. */
export async function saveReview(account: string, slug: string, was: OwnReview | null, { stars, text }: { stars: number; text: string },
  send: Send = fetch): Promise<{ review: OwnReview } | { problem: ReviewProblem }> {
  const words = text.trim();
  const answer = await ask(send, was ? "/api/shopper/reviews/" + encodeURIComponent(was.id) : "/api/reviews/" + encodeURIComponent(slug), {
    method: "POST", headers: { "Content-Type": "application/json", ...forAccount(account) },
    body: JSON.stringify({ ...(was && { action: "edit", revision: was.revision }), stars, ...(words && { text: words }) }),
  });
  // 201 for a new review, 200 for a change.
  if ((answer?.status === 201 || answer?.status === 200) && answer.result) return answer.result as { review: OwnReview };
  const problem = known(answer?.error);
  if (problem) return { problem };
  const now = await readReviews(account, slug, firstAsked, send);
  if ("problem" in now) return { problem: "unconfirmed" };
  const review = now.mine?.review;
  return review && review.stars === stars && (review.text ?? "") === words ? { review } : { problem: "failed" };
}

/** A hidden review stays as it is, and so does one whose time to change it has ended. */
export const mayEdit = (review: OwnReview, now = Date.now()) => review.hiddenReason === null && now < Date.parse(review.editableUntil);

/** Says whether another person's review helped. Null takes it back. The same choice twice changes nothing. */
export async function voteOn(account: string, id: string, helpful: boolean | null, send: Send = fetch):
  Promise<{ review: Review } | { problem: ReviewProblem }> {
  const answer = await ask(send, "/api/shopper/reviews/" + encodeURIComponent(id), {
    method: "POST", headers: { "Content-Type": "application/json", ...forAccount(account) },
    body: JSON.stringify({ action: "vote", ...(helpful !== null && { helpful }) }),
  });
  if (answer?.status === 200 && answer.result) return answer.result as { review: Review };
  return { problem: known(answer?.error) ?? "unconfirmed" };
}

export function reviewWords(problem: ReviewProblem, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (problem) {
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يتغير شيء.", "Another account is signed in on this browser now. Nothing was changed.");
    case "denied": return t("لا يمكن لهذا الحساب كتابة المراجعات أو التصويت عليها.", "This account cannot write reviews or vote on them.");
    case "missing": return t("لم تعد هذه المراجعة أو هذا المنتج متاحًا.", "This review or product is no longer available.");
    case "own": return t("لا يمكنك تقييم منتج من متجرك أو التصويت على مراجعتك.", "You cannot review a product of your own store or vote on your own review.");
    case "not_received": return t("يمكنك كتابة مراجعة بعد استلام المنتج.", "You can write a review after you have received the product.");
    case "exists": return t("كتبت مراجعة لهذا المنتج من قبل. حمّل الصفحة من جديد لتراها.", "You already reviewed this product. Load the page again to see it.");
    case "stale": return t("تغيّرت مراجعتك في مكان آخر. حمّل الصفحة من جديد ثم عدّلها.", "Your review was changed somewhere else. Load the page again, then edit it.");
    case "hidden": return t("أُخفيت هذه المراجعة، ولا يمكن تعديلها.", "This review was hidden and cannot be changed.");
    case "closed": return t("انتهى وقت تعديل هذه المراجعة.", "The time to change this review has ended.");
    case "stores_closed": return t("المراجعات غير متاحة بعد.", "Reviews are not open yet.");
    case "failed": return t("لم يُحفظ التغيير. حاول مرة أخرى.", "The change was not saved. Try again.");
    case "unconfirmed": return t("انقطع الاتصال، ولا نعرف إن حُفظ التغيير. حاول مرة أخرى.",
      "The connection broke, so we do not know whether the change was saved. Try again.");
  }
}

/** The Arabic word changes with the number, as in lib/count.ts. */
function counted(count: number, lang: Locale, [one, two, few, many, other]: [string, string, string, string, string], en: string): string {
  const digits = count.toLocaleString("en-US");
  if (lang === "en") return `${digits} ${count === 1 ? en : en + "s"}`;
  if (count === 1 || count === 2) return count === 1 ? one : two;
  const last = count % 100;
  return `${digits} ${last >= 3 && last <= 10 ? few : last >= 11 ? many : other}`;
}
export const countReviews = (count: number, lang: Locale) =>
  counted(count, lang, ["مراجعة واحدة", "مراجعتان", "مراجعات", "مراجعة", "مراجعة"], "review");
export const countRatings = (count: number, lang: Locale) =>
  counted(count, lang, ["تقييم واحد", "تقييمان", "تقييمات", "تقييمًا", "تقييم"], "rating");

/** The day in Riyadh, with the digits 0 to 9: "15 سبتمبر 2025". */
export const dayWords = (at: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB",
  { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(at));

/** How long the line of one score is, in percent of all ratings. */
export const lineShare = (count: number, ratings: number) => ratings > 0 ? Math.round(count / ratings * 100) : 0;
