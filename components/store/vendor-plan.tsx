"use client";

import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { choosePlan, type Period, type Plan, type PlanScreen } from "../../lib/vendor-plan";
import { MenuIcon } from "./dashboard-icons";
import start from "./vendor-start.module.css";
import css from "./vendor-plan.module.css";

/** Choosing a plan (V049, and the drawing of 23 December 2026). Plans and prices come from the server. */
export function VendorPlan({ lang, account, of, revision, plans, chosen }: { lang: Locale } & Omit<Extract<PlanScreen, { kind: "open" }>, "kind">) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const home = "/vendor/start" + ("store" in of ? "?store=" + of.store : "");
  const [period, setPeriod] = useState<Period>(chosen?.period ?? "month");
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<{ text: string; reload: boolean } | null>(null);
  // A second press comes before the screen shows the first one.
  const working = useRef(false);
  const name = (plan: Plan | undefined) => plan ? lang === "ar" ? plan.nameAr : plan.nameEn : "";
  const day = (date: string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(date));
  const undecided = plans.every(({ monthlyMinor, yearlyMinor }) => !monthlyMinor && !yearlyMinor);
  const money = (minor: number) => {
    const amount = new Intl.NumberFormat("en", { minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
    return t(`${amount} ر.س`, `SAR ${amount}`);
  };

  async function choose(planId: string) {
    if (working.current) return;
    working.current = true;
    setBusy(planId);
    setTrouble(null);
    const answer = await choosePlan(account, of, revision, crypto.randomUUID(), planId, period);
    // The button stays busy until Home comes, which shows the plan.
    if (answer.ok) return window.location.assign(home);
    if (answer.code === "signed_out") return window.location.assign("/sign-in?next=" + encodeURIComponent("/vendor/plan" + ("store" in of ? "?store=" + of.store : "")));
    const { code } = answer;
    setTrouble(code === "unconfirmed" ? { reload: true, text: t("انقطع الاتصال، وقد يكون اختيارك حُفظ. حدّث الصفحة قبل المحاولة مرة أخرى.", "The connection broke, so your choice may have been saved. Reload the page before you try again.") }
      : ["stale", "closed", "missing"].includes(code) ? { reload: true, text: t("تغيّرت باقتك في مكان آخر. حدّث الصفحة لتراها.", "Your plan was changed somewhere else. Reload the page to see it.") }
        : ["unknown_plan", "invalid"].includes(code) ? { reload: true, text: t("لم تعد هذه الباقة متاحة. حدّث الصفحة واختر غيرها.", "This plan is no longer offered. Reload the page and choose another one.") }
          : code === "other_account" ? { reload: true, text: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.") }
            : code === "denied" ? { reload: false, text: t("ليست لديك صلاحية لاختيار الباقة.", "You do not have the right to choose the plan.") }
              : { reload: false, text: t("تعذّر الحفظ الآن. حاول مرة أخرى.", "This could not be saved just now. Try again.") });
    setBusy(null);
    working.current = false;
  }

  const running = chosen && plans.find(({ id }) => id === chosen.planId);
  return (
    <section className={`${start.page} ${css.page}`} aria-labelledby="plan-title">
      <div className={css.title}>
        <div><h1 id="plan-title">{t("اختر باقتك", "Choose your plan")}</h1>
          <p>{"store" in of ? t("تستطيع تغييرها لاحقًا من هذه الصفحة.", "You can change it later on this page.")
            : t("تبدأ الباقة يوم توافق سوقك على طلبك. تستطيع تغييرها قبل ذلك.", "The plan starts on the day Souqak approves your application. You can change it before then.")}</p></div>
        <fieldset className={css.period} disabled={!!busy}><legend className="spoken">{t("مدة الدفع", "Billing period")}</legend>
          {([["month", t("شهري", "Monthly")], ["year", t("سنوي", "Yearly")]] as const).map(([value, words]) =>
            <label key={value}><input className="spoken" type="radio" name="period" checked={period === value} onChange={() => setPeriod(value)} />{words}</label>)}</fieldset>
      </div>
      <p className={css.note}><MenuIcon name="info" /><span>{undecided ? t("لم تُحدَّد الأسعار بعد. لا تدفع شيئًا الآن.", "The prices are not decided yet. You pay nothing now.") : t("لا تدفع شيئًا الآن.", "You pay nothing now.")}</span></p>
      {chosen?.next && <p className={css.now} role="note">{t(`تنتقل إلى باقة «${name(plans.find(({ id }) => id === chosen.next!.planId))}» يوم ${day(chosen.next.from)}.`, `You move to the ${name(plans.find(({ id }) => id === chosen.next!.planId))} plan on ${day(chosen.next.from)}.`)}</p>}
      {chosen?.endsOn && <p className={css.now} role="note">{t(`أوقفت باقتك. تنتهي يوم ${day(chosen.endsOn)}.`, `You stopped your plan. It ends on ${day(chosen.endsOn)}.`)}</p>}
      {trouble && <div className={css.trouble} role="alert"><p>{trouble.text}</p>{trouble.reload && <button type="button" onClick={() => window.location.reload()}>{t("حدّث الصفحة", "Reload the page")}</button>}</div>}
      {plans.length ? <ul className={css.plans}>
        {plans.map((plan, n) => {
          const price = period === "month" ? plan.monthlyMinor : plan.yearlyMinor, mine = plan.id === running?.id;
          // The one that runs now for this period. Choosing it again takes back a change or a stop.
          const now = mine && period === chosen!.period, same = now && !chosen!.next && !chosen!.endsOn;
          const comes = chosen?.next?.planId === plan.id && chosen.next.period === period;
          const words = busy === plan.id ? t("جارٍ الحفظ…", "Saving…") : same ? t("هذه باقتك", "This is your plan") : comes ? t("اخترتها", "Already chosen") : now ? t(`ابقَ على ${name(plan)}`, `Stay on ${name(plan)}`) : t(`اختر ${name(plan)}`, `Choose ${name(plan)}`);
          return <li className={`${start.card} ${css.plan}`} key={plan.id}>
            <div className={css.head}><h2>{name(plan)}</h2>
              {mine ? <span className={`${start.label} ${start.now}`}>{t("باقتك الحالية", "Your plan")}</span> : plan.recommended && <span className={start.label}>{t("موصى بها", "Recommended")}</span>}</div>
            <p className={css.price}>{price ? <bdi>{money(price)}</bdi> : t("السعر لم يُحدَّد بعد", "Price not set yet")}</p>
            {!!price && <small>{period === "month" ? t("كل شهر", "every month") : t("كل سنة", "every year")}</small>}
            <ul>{(lang === "ar" ? plan.featuresAr : plan.featuresEn).map(feature => <li key={feature}><MenuIcon name="check" size={16} width={1.5} />{feature}</li>)}</ul>
            <button type="button" className={`${start.button} ${start.wide} ${!running && !n ? start.main : css.second}`} disabled={same || comes} aria-disabled={!!busy || undefined} onClick={() => void choose(plan.id)}>{words}</button>
          </li>;
        })}
      </ul> : <p className={`${start.card} ${css.none}`}>{t("لا توجد باقات متاحة الآن.", "No plans are offered at the moment.")}</p>}
      <div className={`${start.card} ${css.later}`}><p>{chosen ? t("لا تريد التغيير؟", "Nothing to change?") : t("لست متأكدًا؟ أكمل الآن بلا باقة، واخترها قبل افتتاح متجرك.", "Not sure? Continue without a plan and choose one before you open your store.")}</p>
        <a className={`${start.button} ${start.edge} ${css.small}`} href={home}>{chosen ? t("العودة إلى الرئيسية", "Back to Home") : t("اختر لاحقًا", "Choose later")}</a></div>
    </section>
  );
}
