"use client";
import { BadgeCheck, CalendarDays, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  countRatings, countReviews, dayWords, firstAsked, lineShare, mayEdit, readReviews, reviewSorts, reviewWords, saveReview, voteOn, type Asked, type ReviewProblem,
} from "../../lib/product-reviews";
import type { OwnReview, Review, Reviews } from "../../lib/server/reviews";
import { inWords, pictureAddress } from "../../lib/store-page";
import css from "./product-reviews.module.css";
import { useToast } from "./store-page";
import page from "./store-page.module.css";

type Say = (ar: string, en: string) => string;
const longest = 2000;

/** W024, the reviews of one product: a part of the product page that reads its own list as soon as it is on the page. */
export function ProductReviews({ lang, slug, owner, signIn }: {
  lang: Locale;
  slug: string;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  /** Where a guest signs in and comes back from. */
  signIn: string;
}) {
  const t: Say = (ar, en) => lang === "ar" ? ar : en;
  const id = useId();
  const [asked, ask] = useState<Asked>(firstAsked);
  const [found, setFound] = useState<Reviews | null>(null);
  const [problem, setProblem] = useState<ReviewProblem | null>(null);
  const [loading, setLoading] = useState(true);
  const [round, again] = useState(0);
  const [voting, setVoting] = useState<string | null>(null);
  const [toast, say] = useToast();
  // The form comes and goes, and the keyboard would lose its place with it.
  const own = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    void readReviews(owner, slug, asked).then(answer => {
      // Another score, order or product was asked for in the meantime.
      if (!current) return;
      setLoading(false);
      if ("problem" in answer) return setProblem(answer.problem);
      setProblem(null);
      setFound(before => asked.page === 1 || !before ? answer
        // A review written since the last page moves the others along: none may appear twice.
        : { ...answer, list: [...before.list, ...answer.list.filter(one => before.list.every(other => other.id !== one.id))] });
    });
    return () => { current = false; };
  }, [owner, slug, asked, round]);

  async function vote(review: Review, helpful: boolean) {
    if (!owner || voting) return;
    setVoting(review.id);
    const answer = await voteOn(owner, review.id, review.vote === helpful ? null : helpful);
    setVoting(null);
    if ("problem" in answer) return say(reviewWords(answer.problem, lang));
    setFound(before => before && { ...before, list: before.list.map(one => one.id === review.id ? answer.review : one) });
  }

  if (!found) return (
    <div className={css.reviews} aria-busy={loading || undefined}>
      {problem && !loading
        ? <p role="alert">{problem === "stores_closed" ? reviewWords(problem, lang) : <>{t("تعذّر تحميل المراجعات الآن. ", "The reviews could not be loaded. ")}
          <button type="button" className={css.link} onClick={() => again(round + 1)}>{t("حاول مرة أخرى", "Try again")}</button></>}</p>
        : <p role="status">{t("جارٍ تحميل المراجعات…", "Loading the reviews…")}</p>}
    </div>
  );

  const { mine, list, total, ratings, average } = found;
  const names: Record<Asked["sort"], string> = {
    newest: t("الأحدث", "Newest"), highest: t("الأعلى تقييمًا", "Highest rated"), lowest: t("الأقل تقييمًا", "Lowest rated"), helpful: t("الأكثر فائدة", "Most helpful"),
  };
  // Beside what was pressed: above the list for another order, below it for more reviews.
  const failed = problem && <p role="alert">{t("تعذّر تحميل المراجعات الآن. ", "The reviews could not be loaded. ")}
    <button type="button" className={css.link} onClick={() => again(round + 1)}>{t("حاول مرة أخرى", "Try again")}</button></p>;
  return (
    <div className={css.reviews} aria-busy={loading || undefined}>
      <h2>{t("نظرة عامة على المراجعات", "Reviews overview")}</h2>
      {average === null ? <p className={css.quiet}>{t("لم يقيّم أحد هذا المنتج بعد.", "Nobody has rated this product yet.")}</p> : (
        <div className={css.overview}>
          <div className={css.total}>
            <Star size={48} />
            <p className={css.score}><bdi dir="ltr">{average.toFixed(1)}</bdi> <span>{t("من 5", "of 5")}</span></p>
            <p className={css.counts}><span>{countReviews(found.reviews, lang)}</span><i aria-hidden="true" /><span>{countRatings(ratings, lang)}</span></p>
          </div>
          <ul className={css.lines} aria-label={t("عدد التقييمات لكل درجة", "Number of ratings for each score")}>
            {([5, 4, 3, 2, 1] as const).map(score => {
              const count = found.stars[score];
              return <li key={score}><span>{score}<span className="spoken">{t(" من 5: ", " of 5: ")}</span></span>
                <span className={css.line} aria-hidden="true"><i style={{ inlineSize: lineShare(count, ratings) + "%" }} /></span><span>{count.toLocaleString("en-US")}</span></li>;
            })}
          </ul>
        </div>
      )}

      <div ref={own} tabIndex={-1} className={css.own}>
        <Mine key={mine?.review?.revision ?? "none"} {...{ t, lang, slug, owner, signIn, mine }} left={() => own.current?.focus()}
          saved={() => { say(t("حُفظت مراجعتك", "Your review is saved")); ask({ ...asked, page: 1 }); }} />
      </div>

      {found.reviews > 0 && <>
        <h2 id={id + "all"}>{t("جميع المراجعات", "All reviews")}</h2>
        <div className={css.sorting}>
          <label><span>{t("نجوم التقييم", "Stars")}</span>
            <select value={asked.stars ?? ""} onChange={event => ask({ ...asked, stars: Number(event.target.value) || null, page: 1 })}>
              <option value="">{t("الكل", "All")}</option>{[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score}</option>)}</select></label>
          <label><span>{t("ترتيب حسب", "Sort by")}</span>
            <select value={asked.sort} onChange={event => ask({ ...asked, sort: event.target.value as Asked["sort"], page: 1 })}>
              {reviewSorts.map(sort => <option key={sort} value={sort}>{names[sort]}</option>)}</select></label>
        </div>
        <p className="spoken" role="status">{loading ? "" : countReviews(total, lang)}</p>
        {asked.page === 1 && failed}
        {!list.length && !problem && <p className={css.quiet}>{t("لا توجد مراجعة مكتوبة بهذا التقييم. ", "No written review has this score. ")}
          <button type="button" className={css.link} onClick={() => ask(firstAsked)}>{t("عرض كل المراجعات", "Show all reviews")}</button></p>}
        <ul className={css.list} aria-labelledby={id + "all"}>
          {list.map(review => <li key={review.id}><One {...{ t, lang, review }} votes={
            review.id === mine?.review?.id ? null : (helpful: boolean) => {
              const count = helpful ? review.helpful : review.notHelpful, words = helpful ? t("مفيد", "Helpful") : t("غير مفيد", "Not helpful");
              const inside = <>{helpful ? <ThumbsUp size={16} strokeWidth={1.5} aria-hidden="true" /> : <ThumbsDown size={16} strokeWidth={1.5} aria-hidden="true" />}<span className="spoken">{words}</span>{count}</>;
              return owner
                ? <button type="button" className={css.vote} aria-pressed={review.vote === helpful} aria-disabled={voting === review.id || undefined} onClick={() => vote(review, helpful)}>{inside}</button>
                : <a className={css.vote} href={signIn}>{inside}<span className="spoken">{t("، سجّل الدخول للتصويت", ", sign in to vote")}</span></a>;
            }} /></li>)}
        </ul>
        {asked.page > 1 && failed}
        {list.length < total && !problem && (
          <button type="button" className={css.more} aria-disabled={loading || undefined} onClick={() => { if (!loading) ask({ ...asked, page: asked.page + 1 }); }}>
            {loading ? t("جارٍ التحميل…", "Loading…") : t("عرض المزيد من المراجعات", "Show more reviews")}</button>
        )}
      </>}
      <p className={page.toast} role="status">{toast}</p>
    </div>
  );
}

/** What the reader may do: sign in, wait for the product, write a review, or change the one they wrote. */
function Mine({ t, lang, slug, owner, signIn, mine, left, saved }: {
  t: Say; lang: Locale; slug: string; owner: string | null; signIn: string; mine: Reviews["mine"]; left: () => void; saved: () => void;
}) {
  const id = useId(), review = mine?.review ?? null;
  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState(review?.stars ?? 0);
  const [text, setText] = useState(review?.text ?? "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (open) form.current?.querySelector<HTMLInputElement>("input[type=radio]")?.focus(); }, [open]);

  if (!owner) return <p className={css.quiet}>{t("يمكن لمن استلم المنتج أن يكتب مراجعة. ", "Anyone who received this product can review it. ")}<a className={css.link} href={signIn}>{t("سجّل الدخول", "Sign in")}</a></p>;
  if (!mine) return null;
  if (!review && !mine.mayWrite) return <p className={css.quiet}>{reviewWords("not_received", lang)}</p>;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !owner) return;
    if (!stars) {
      setProblem(t("اختر عدد النجوم.", "Choose the number of stars."));
      return form.current?.querySelector<HTMLInputElement>("input[type=radio]")?.focus();
    }
    setBusy(true);
    setProblem("");
    const answer = await saveReview(owner, slug, review, { stars, text });
    setBusy(false);
    if ("problem" in answer) return setProblem(reviewWords(answer.problem, lang));
    setOpen(false);
    left();
    saved();
  }

  return (
    <section className={css.mine} aria-labelledby={id + "mine"}>
      <h2 id={id + "mine"}>{review ? t("مراجعتك", "Your review") : t("قيّم هذا المنتج", "Rate this product")}</h2>
      {review?.hiddenReason && <p className={css.hidden}>{t("مراجعتك مخفية عن الآخرين. السبب: ", "Your review is hidden from others. The reason: ")}<bdi>{review.hiddenReason}</bdi></p>}
      {review && !open && <One {...{ t, lang, review }} votes={null} />}
      {!open ? (!review || mayEdit(review)) && (
        <button type="button" className={css.second} onClick={() => setOpen(true)}>{review ? t("تعديل المراجعة", "Edit the review") : t("كتابة مراجعة", "Write a review")}</button>
      ) : (
        <form ref={form} onSubmit={send} noValidate>
          <fieldset className={css.choose} aria-describedby={problem ? id + "problem" : undefined}>
            <legend>{t("تقييمك", "Your rating")}</legend>
            {[1, 2, 3, 4, 5].map(score => (
              <label key={score} data-on={score <= stars || undefined}><input type="radio" name={id + "stars"} value={score} checked={stars === score} onChange={() => { setStars(score); setProblem(""); }} />
                <Star size={32} /><span className="spoken">{t(`${score} من 5`, `${score} of 5`)}</span></label>
            ))}
          </fieldset>
          <label className={css.words}><span>{t("مراجعتك (اختياري)", "Your review (optional)")}</span>
            <textarea rows={4} maxLength={longest} value={text} dir="auto" onChange={event => setText(event.target.value)} /></label>
          <p className={css.problem} id={id + "problem"} role="alert">{problem}</p>
          <div className={css.answers}>
            <button type="submit" className={css.second} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : review ? t("حفظ التعديل", "Save the change") : t("نشر المراجعة", "Publish the review")}</button>
            <button type="button" className={css.link} onClick={() => { if (busy) return; setOpen(false); left(); setProblem(""); setStars(review?.stars ?? 0); setText(review?.text ?? ""); }}>{t("إلغاء", "Cancel")}</button>
          </div>
        </form>
      )}
    </section>
  );
}

function One({ t, lang, review, votes }: { t: Say; lang: Locale; review: Review; votes: ((helpful: boolean) => React.ReactNode) | null }) {
  const id = useId(), option = inWords({ ar: review.optionAr, en: review.optionEn }, lang);
  return (
    <article className={css.one} aria-labelledby={id} data-testid="review">
      <div className={css.who}>
        {/* No public name is decided, so a review without one says what is known: this person bought the product. */}
        <h3 id={id}>{review.name ? <bdi>{review.name}</bdi> : t("مشترٍ موثّق", "Verified buyer")}</h3>
        <p className={css.given}><span className="spoken">{t("التقييم", "Rating")} </span><bdi>{review.stars}</bdi><span className="spoken">{t(" من 5", " of 5")}</span><span className={css.stars} aria-hidden="true">
          {[1, 2, 3, 4, 5].map(score => <span key={score} data-on={score <= review.stars || undefined}><Star size={16} /></span>)}</span></p>
        <p className={css.fact}><CalendarDays size={16} strokeWidth={1.4} aria-hidden="true" />{dayWords(review.writtenAt, lang)}{review.editedAt && t("، معدّلة", ", edited")}</p>
        {review.name && <p className={css.fact}><BadgeCheck size={16} strokeWidth={1.4} aria-hidden="true" />{t("مشترٍ موثّق", "Verified buyer")}</p>}
      </div>
      <div className={css.said}>
        {option && <p className={css.option}>{option}</p>}
        {review.text && <p className={css.text} lang={review.language ?? undefined} dir="auto">{review.text}</p>}
        {review.photos.length > 0 && <ul className={css.photos}>{review.photos.map(({ id: photo, width, height }, at) => (
          <li key={photo}><a href={pictureAddress(photo)!} target="_blank" rel="noreferrer"><img src={pictureAddress(photo)!} width={width} height={height} loading="lazy" alt={t(`صورة من المشتري ${at + 1}`, `Buyer photo ${at + 1}`)} /></a></li>))}</ul>}
        {review.answer && <div className={css.answer}><h4>{t("رد المتجر", "The store's answer")}</h4><p className={css.text} lang={review.answer.language} dir="auto">{review.answer.text}</p></div>}
        {votes && <><p className={css.ask} id={id + "ask"}>{t("هل هذا مفيد؟", "Was this helpful?")}</p><div className={css.votes} role="group" aria-labelledby={`${id}ask ${id}`}>{votes(false)}{votes(true)}</div></>}
      </div>
    </article>
  );
}

const Star = ({ size }: { size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5-4.8-4.6 6.6-.9z" /></svg>
);
