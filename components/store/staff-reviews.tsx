"use client";
import { Star } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { say } from "../../lib/staff-applications";
import { inWords, moderateReview, mostHideReason, nameIn, reviewHistory, reviewsAddress, reviewStates, reviewStateWords, troubleText, type ReviewLine, type ReviewPage, type ReviewState, type StaffReview, type Trouble } from "../../lib/staff-pages";
import { When } from "./staff-applications";
import css from "./staff-applications.module.css";
import { Nothing, Pages, Problem, ReasonField, Said, Tabs, useWork, Window } from "./staff-parts";
import own from "./staff-parts.module.css";
import look from "./staff-reviews.module.css";

export const ReviewTabs = ({ lang, state }: { lang: Locale; state: ReviewState }) =>
  <Tabs label={say(lang)("حالة التقييم", "State of the review")} tabs={reviewStates.map(one => ({ href: reviewsAddress(one), words: inWords(reviewStateWords[one], lang), now: one === state }))} />;

export function ReviewList({ lang, state, found, account }: { lang: Locale; state: ReviewState; found: ReviewPage; account: string }) {
  const t = say(lang), work = useWork(), here = reviewsAddress(state, found.page);
  const [hiding, setHiding] = useState<StaffReview | null>(null), [showing, setShowing] = useState<StaffReview | null>(null);
  /** What was typed for a review stays while its window is closed. */
  const [draft, setDraft] = useState({ id: "", words: "" }), [empty, setEmpty] = useState(false);
  const wrong = work.refused?.at === "hide" && !!work.refused.answer.fields.reason;

  async function hide(review: StaffReview, close: () => void) {
    if (!draft.words.trim()) return setEmpty(true);
    if (!await work.work("hide", () => moderateReview(account, review, draft.words), () => t("أُخفي التقييم عن المتسوقين.", "The review is hidden from shoppers."))) return;
    setDraft({ id: "", words: "" });
    close();
  }

  const nothing: Record<ReviewState, [string, string]> = {
    all: [t("لا توجد تقييمات بعد", "There are no reviews yet"), t("عندما يقيّم مشترٍ منتجًا وصله يظهر هنا.", "When a buyer reviews a product they received, it appears here.")],
    waiting: [t("لا يوجد تقييم بانتظار رد", "No review is waiting for an answer"), t("التقييمات المكتوبة التي لم يرد عليها المتجر تظهر هنا.", "Written reviews the store has not answered appear here.")],
    answered: [t("لم يرد أي متجر على تقييم بعد", "No store has answered a review yet"), t("التقييمات التي ردّ عليها المتجر تظهر هنا.", "Reviews the store answered appear here.")],
    hidden: [t("لا توجد تقييمات مخفية", "No review is hidden"), t("التقييمات التي يخفيها الفريق تظهر هنا.", "Reviews the team hides appear here.")],
  };
  return (
    <>
      <div className={look.said}><Said work={work} /></div>
      {!found.reviews.length ? (
        found.total ? <Nothing title={t("لم يبقَ شيء في هذه الصفحة", "Nothing is left on this page")}><a className={css.second} href={reviewsAddress(state)}>{t("الصفحة الأولى", "The first page")}</a></Nothing>
          : <Nothing title={nothing[state][0]} text={nothing[state][1]} />
      ) : (
        <ul>
          {found.reviews.map(review => <ReviewCard key={review.id + " " + review.revision} lang={lang} review={review} account={account} blocked={work.blocked}
            moderate={() => { work.forget(); setEmpty(false); if (review.hiddenReason === null) { setHiding(review); if (draft.id !== review.id) setDraft({ id: review.id, words: "" }); } else setShowing(review); }}>
            <Problem lang={lang} work={work} at={"show " + review.id} here={here} />
          </ReviewCard>)}
        </ul>
      )}
      <Pages lang={lang} page={found.page} size={found.size} total={found.total} to={n => reviewsAddress(state, n)} />

      {hiding && <Window lang={lang} form closed={() => setHiding(null)} title={t("إخفاء هذا التقييم؟", "Hide this review?")} text={t("لا يراه المتسوقون ولا المتجر، ولا يُحسب في المتوسط. يمكنك إظهاره من جديد.", "Neither shoppers nor the store see it, and it does not count in the average. You can show it again.")}>
        {close => <>
          <ReasonField lang={lang} label={t("سبب الإخفاء", "Reason for hiding it")} most={mostHideReason} value={draft.words} change={words => { setDraft({ id: hiding.id, words }); setEmpty(false); }} empty={empty} wrong={wrong} busy={!!work.busy}
            help={t(`يقرأ كاتب التقييم هذا السبب. حتى ${mostHideReason} حرف في سطر واحد.`, `The person who wrote the review reads this reason. Up to ${mostHideReason} characters in one line.`)} />
          {!wrong && <Problem lang={lang} work={work} at="hide" here={here} />}
          <div className={own.buttons}><button type="button" className={css.main + " " + css.delete} aria-disabled={work.blocked || undefined} onClick={() => hide(hiding, close)}>{work.busy ? t("جارٍ الإخفاء…", "Hiding…") : t("إخفاء التقييم", "Hide the review")}</button></div>
        </>}
      </Window>}
      {showing && <Window lang={lang} closed={() => setShowing(null)} title={t("إظهار التقييم من جديد؟", "Show this review again?")} text={t("يراه المتسوقون والمتجر، ويُحسب في المتوسط.", "Shoppers and the store see it, and it counts in the average.")}>
        {close => <>
          <button type="button" className={css.main} onClick={() => { close(); void work.work("show " + showing.id, () => moderateReview(account, showing, null), () => t("يظهر التقييم للمتسوقين من جديد.", "Shoppers see the review again.")); }}>{t("نعم، أظهره", "Yes, show it")}</button>
          <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
        </>}
      </Window>}
    </>
  );
}

function Stars({ lang, count }: { lang: Locale; count: number }) {
  return <span className={look.stars} role="img" aria-label={say(lang)(`${count} من 5 نجوم`, `${count} of 5 stars`)}>{[1, 2, 3, 4, 5].map(n => <Star key={n} size={18} strokeWidth={1.5} data-full={n <= count || undefined} aria-hidden="true" />)}</span>;
}

function ReviewCard({ lang, review, account, blocked, moderate, children }: { lang: Locale; review: StaffReview; account: string; blocked: boolean; moderate: () => void; children: React.ReactNode }) {
  const t = say(lang), hidden = review.hiddenReason !== null, name = nameIn(review.product, lang);
  const option = nameIn({ nameAr: review.optionAr, nameEn: review.optionEn }, lang);
  const [history, setHistory] = useState<ReviewLine[] | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [trouble, setTrouble] = useState<Trouble | null>(null);
  async function toggle() {
    if (busy) return;
    if (history) return setOpen(!open);
    setBusy(true);
    setTrouble(null);
    const found = await reviewHistory(account, review.id);
    setBusy(false);
    if (!found.ok) return setTrouble(found.trouble);
    setHistory(found.value.history ?? []);
    setOpen(true);
  }
  return (
    <li className={own.entry}>
      <div className={own.entryHead}>
        <div><b className={own.names}><bdi>{name}</bdi></b>{option && <span className={own.sub}><bdi>{option}</bdi></span>}</div>
        {hidden ? <span className={css.badge + " " + own.small} data-status="refused">{t("مخفي", "Hidden")}</span> : review.answer && <span className={css.badge + " " + own.small} data-status="approved">{t("ردّ المتجر", "Answered")}</span>}
      </div>
      <p className={own.entryLine}><Stars lang={lang} count={review.stars} /><When at={review.writtenAt} lang={lang} />{review.editedAt && <span>{t("عُدّل", "Edited")}</span>}
        {review.helpful + review.notHelpful > 0 && <span>{t(`مفيد: ${review.helpful}، غير مفيد: ${review.notHelpful}`, `Helpful: ${review.helpful}, not helpful: ${review.notHelpful}`)}</span>}</p>
      {review.text ? <p className={look.words} dir="auto">{review.text}</p> : <p className={own.help}>{t("نجوم فقط، بلا نص.", "Stars only, without words.")}</p>}
      {review.photos.length > 0 && <ul className={look.photos}>{review.photos.map(({ id, width, height }, n) => <li key={id}><a href={"/api/files/" + encodeURIComponent(id)} target="_blank" rel="noopener">
        <img src={"/api/files/" + encodeURIComponent(id)} width={width} height={height} loading="lazy" alt={t(`صورة ${n + 1} من المشتري`, `Picture ${n + 1} from the buyer`)} /></a></li>)}</ul>}
      {review.answer && <div className={look.answer}><small>{t("رد المتجر، ", "The store's answer, ")}<When at={review.answer.at} lang={lang} /></small><p dir="auto">{review.answer.text}</p></div>}
      {hidden && <p className={look.reason}>{t("سبب الإخفاء: ", "Reason it is hidden: ")}<bdi>{review.hiddenReason}</bdi></p>}
      <div className={own.acts}>
        <button type="button" className={css.open} aria-disabled={blocked || undefined} aria-label={(hidden ? t("إظهار من جديد: ", "Show again: ") : t("إخفاء: ", "Hide: ")) + name} onClick={() => { if (!blocked) moderate(); }}>{hidden ? t("إظهار من جديد", "Show again") : t("إخفاء", "Hide")}</button>
        <button type="button" className={css.open} aria-expanded={open} aria-disabled={busy || undefined} aria-label={t("سجل التقييم: ", "History: ") + name} onClick={toggle}>{busy ? t("جارٍ التحميل…", "Loading…") : t("السجل", "History")}</button>
      </div>
      {trouble && <p className={css.error} role="alert">{troubleText(trouble, lang)}</p>}
      {children}
      {open && history && <History lang={lang} lines={history} account={account} />}
    </li>
  );
}

function History({ lang, lines, account }: { lang: Locale; lines: ReviewLine[]; account: string }) {
  const t = say(lang);
  const words = { write: t("كتب المشتري التقييم", "The buyer wrote the review"), edit: t("عدّل المشتري التقييم", "The buyer changed the review"), answer: t("ردّ المتجر", "The store answered"),
    hide: t("أُخفي التقييم", "The review was hidden"), show: t("أُظهر التقييم من جديد", "The review was shown again") };
  return (
    <ul className={css.history + " " + own.past}>
      {lines.map((line, n) => <li key={lines.length - n}>{words[line.action]}{typeof line.changes.reason === "string" && <q><bdi>{line.changes.reason}</bdi></q>}
        <small>{(line.action === "hide" || line.action === "show") && (line.actor === account ? t("أنت، ", "You, ") : t("عضو آخر من الفريق، ", "Another member of the team, "))}<When at={line.at} lang={lang} /></small></li>)}
    </ul>
  );
}
