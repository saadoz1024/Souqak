"use client";

import { Check, Minus } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import own from "./vendor-notice-choice.module.css";

/** What happened to the last press. A number is how many the server really marked. */
type Answer = number | "gone" | "failed" | "unconfirmed";

/** "left": the page is opened for nobody now. */
async function markRead(ids: string[], store: string, accountId: string): Promise<Answer | "left"> {
  let response: Response;
  let body: { result?: { marked: number }; error?: string };
  try {
    response = await fetch(`/api/vendor/notices/${encodeURIComponent(store)}/read`, {
      method: "POST",
      // The header is accountHeader of lib/server/request.ts, so that another account in this browser is never changed.
      headers: { "Content-Type": "application/json", "x-souqak-account": accountId },
      body: JSON.stringify({ ids }),
    });
    body = await response.json();
  } catch {
    // They may have been marked before the connection broke. Marking again changes nothing.
    return "unconfirmed";
  }
  if (response.ok && body.result) return body.result.marked;
  if (response.status === 401 || response.status === 403 || body.error === "other_account") return "left";
  return response.status === 404 ? "gone" : body.error === "unconfirmed" ? "unconfirmed" : "failed";
}

const Choices = createContext<{
  unread: string[]; chosen: string[]; answer: Answer | null; busy: boolean;
  choose: (ids: string[]) => void; mark: () => void;
}>({ unread: [], chosen: [], answer: null, busy: false, choose: () => {}, mark: () => {} });

/** Holds the chosen notices. It stands outside FactoryProtected, which takes the list away to check the session.
 * `unread` are the unread notices on the screen: only they can be chosen. Another filter, page or store is another load
 * of the page, which starts without a choice. */
export function NoticeChoices({ store, accountId, unread, children }: {
  store: string;
  accountId: string;
  unread: string[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [ids, setIds] = useState<string[]>([]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [sending, setSending] = useState(false);
  const [loading, startLoading] = useTransition();
  const locked = useRef(false);
  const busy = sending || loading;
  const chosen = ids.filter(id => unread.includes(id));
  // One that left the list is no longer chosen, also when it comes back with a later load.
  if (chosen.length < ids.length) setIds(chosen);

  async function mark() {
    if (locked.current || busy || !chosen.length) return;
    locked.current = true;
    setSending(true);
    setAnswer(null);
    const result = await markRead(chosen, store, accountId);
    locked.current = false;
    if (result === "left") return location.reload();
    setSending(false);
    setAnswer(result);
    if (result === "failed" || result === "unconfirmed") return;
    // After "gone" the fresh list decides: a notice that is still there and unread stays chosen.
    if (result !== "gone") setIds(now => now.filter(id => !chosen.includes(id)));
    startLoading(() => router.refresh());
  }

  return <Choices value={{ unread, chosen, answer, busy, mark: () => void mark(), choose: next => {
    setIds(next);
    setAnswer(null);
  } }}>{children}</Choices>;
}

function Mark({ checked, mixed = false }: { checked: boolean; mixed?: boolean }) {
  return <span className={`${styles.productCheckboxMark} ${own.tick}`}>
    {mixed ? <Minus aria-hidden="true" size={14} /> : checked && <Check aria-hidden="true" size={14} />}
  </span>;
}

/** The tick box of one unread notice. `names` are the ids of the elements that say which notice it is. */
export function NoticeChoice({ id, names }: { id: string; names: string }) {
  const { chosen, choose } = useContext(Choices);
  const checked = chosen.includes(id);
  return <label className={`${styles.productCheckboxTarget} ${own.box}`}>
    <input id={"choose-" + id} type="checkbox" checked={checked} aria-labelledby={names}
      onChange={() => choose(checked ? chosen.filter(other => other !== id) : [...chosen, id])} />
    <Mark checked={checked} />
  </label>;
}

/** What the last press did, and the bar above the list. `countId` gets the keyboard when the bar goes.
 * `empty`: there is no list, which the page says itself. */
export function NoticeChoiceBar({ lang, countId, empty }: { lang: Locale; countId: string; empty: boolean }) {
  const { unread, chosen, answer, busy, choose, mark } = useContext(Choices);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const all = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  const some = chosen.length > 0, every = some && chosen.length === unread.length;
  const shown = unread.length > 0;

  useEffect(() => {
    if (all.current) all.current.indeterminate = some && !every;
  });
  // The last unread notice of the page takes the bar with it, and the button that was pressed.
  useLayoutEffect(() => {
    if (!shown && hadFocus.current && document.activeElement === document.body)
      document.getElementById(countId)?.focus({ preventScroll: true });
    hadFocus.current = false;
  }, [shown, countId]);

  const told = typeof answer !== "number" ? ""
    : answer === 0 ? t("كانت مقروءة من قبل.", "They were already read.")
    : answer === 1 ? t("أصبح إشعار واحد مقروءًا.", "1 notification marked as read.")
    : t(answer === 2 ? "أصبح إشعاران مقروءين." : answer <= 10 ? `أصبحت ${answer} إشعارات مقروءة.` : `أصبح ${answer} إشعارًا مقروءًا.`,
      `${answer} notifications marked as read.`);
  const problem = answer === "failed"
    ? t("تعذّر تحديدها كمقروءة. ما زال اختيارك كما هو، حاول مرة أخرى.", "Couldn’t mark them as read. Your selection is kept, so try again.")
    : answer === "unconfirmed"
      ? t("لم نتأكد من تحديدها كمقروءة. ما زال اختيارك كما هو، حاول مرة أخرى.", "We couldn’t confirm that they are marked. Your selection is kept, so try again.")
      : answer === "gone" ? t("لم تعد هذه الإشعارات متاحة.", "These notifications are no longer available.") : "";
  return <>
    {/* Always there, because a screen reader only reads out what changes inside something it already knows. */}
    <p role="status" className={own.told}>{told}</p>
    {problem && <p role="alert" className={`${own.told} ${own.problem}`}>{problem}</p>}
    {!shown ? !empty && <p className={own.none}>{t("لا توجد إشعارات غير مقروءة في هذه الصفحة.", "No unread notifications on this page.")}</p>
      : <div className={own.bar} data-chosen={some || undefined} data-testid="notice-bar">
        <label className={own.all}>
          <span className={`${styles.productCheckboxTarget} ${own.box}`}>
            <input ref={all} id="choose-all" type="checkbox" checked={every} aria-label={t("اختيار غير المقروءة في هذه الصفحة", "Select unread on this page")}
              onChange={() => choose(every ? [] : unread)} />
            <Mark checked={every} mixed={some && !every} />
          </span>
          <span>{some ? <bdi>{t(`${chosen.length} محدد`, `${chosen.length} selected`)}</bdi>
            : t("اختيار غير المقروءة في هذه الصفحة", "Select unread on this page")}</span>
        </label>
        <div className={own.actions}>
          {some ? <button type="button" className={`${styles.textButton} ${own.clear}`} onClick={() => {
            choose([]);
            // This button goes with the choice.
            all.current?.focus({ preventScroll: true });
          }}>{t("إلغاء الاختيار", "Clear selection")}</button>
            : <span id="mark-hint" className={own.hint}>{t("اختر إشعارًا أولًا.", "Select a notification first.")}</span>}
          {/* Never `disabled`, which would take the keyboard away from it while it works. */}
          <button ref={button} type="button" className={`${styles.primary} ${own.mark}`} aria-disabled={busy || !some}
            aria-describedby={some ? undefined : "mark-hint"} onClick={() => {
              hadFocus.current = document.activeElement === button.current;
              mark();
            }}>{busy ? t("جارٍ التحديد…", "Marking…") : t("تحديد كمقروءة", "Mark as read")}</button>
        </div>
      </div>}
  </>;
}
