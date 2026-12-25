"use client";
import { ChartColumn, Check, Info, Package, ShoppingCart, TrendingUp, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { day, money } from "../../lib/supplier-orders";
import { changePlan, type InvestorPlan as Plan, type PlanChange, type PlanPage, type PlanPeriod } from "../../lib/wallet";
import look from "./investor-store.module.css";
import { openQuestion } from "./question";
import css from "./investor-plan.module.css";

/** I004. The plans and what runs now come from the server. A price nobody has decided is never shown as free. */
export function InvestorPlan({ lang, account, store, start }: { lang: Locale; account: string; store: string; start: PlanPage }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const [now, setNow] = useState(start), [period, setPeriod] = useState<PlanPeriod>(start.current?.period ?? "month");
  const [busy, setBusy] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null), [asking, setAsking] = useState(false);
  const working = useRef(false), question = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (asking && question.current && !question.current.open) openQuestion(question.current); }, [asking]);

  const { plans, current } = now, name = (plan?: Plan) => plan ? lang === "ar" ? plan.nameAr : plan.nameEn : "", named = (planId: string) => name(plans.find(plan => plan.id === planId));
  const undecided = plans.some(({ monthlyMinor, yearlyMinor }) => !monthlyMinor || !yearlyMinor);
  const words = (code: string) => code === "saved" ? t("حُفظ اختيارك.", "Your choice is saved.")
    : code === "read_again" ? t("لم نتأكد من حفظ اختيارك، فقرأنا باقتك من جديد. ما تراه الآن هو المسجّل: راجعه قبل أن تختار مرة أخرى.", "We could not tell whether your choice was saved, so your plan was read again. What you see now is on record: check it before you choose again.")
      : code === "reload" ? t("انقطع الاتصال، وقد يكون اختيارك حُفظ. حدّث الصفحة قبل المحاولة مرة أخرى.", "The connection broke, so your choice may have been saved. Reload the page before you try again.")
        : code === "denied" ? t("ليست لديك صلاحية لاختيار الباقة.", "You do not have the right to choose the plan.")
          : code === "other_account" ? t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حدّث الصفحة.", "Another account is signed in on this browser now. Reload the page.")
            : t("تعذّر الحفظ الآن، ولم يتغير شيء. حاول مرة أخرى.", "This could not be saved just now, and nothing changed. Try again.");

  async function change(what: PlanChange) {
    if (working.current) return;
    working.current = true;
    setBusy(what.action === "stop" ? "stop" : what.planId);
    setSaid(null);
    const { now: next, code } = await changePlan(account, store, now, what);
    if (code === "signed_out") return window.location.assign("/sign-in?next=" + encodeURIComponent(location.pathname + location.search));
    setNow(next);
    setSaid(code ?? "saved");
    setBusy(null);
    working.current = false;
  }

  const shown = [[Package, t("أفضل المنتجات", "Best products")], [TrendingUp, t("معدل النمو", "Growth rate")], [Undo2, t("معدل الإرجاع", "Return rate")],
    [ShoppingCart, t("متوسط قيمة الطلب", "Average order")], [ChartColumn, t("المبيعات الشهرية", "Monthly sales")]] as const;
  return (
    <section className={css.page} aria-labelledby={id + "title"} aria-busy={!!busy || undefined}>
      <div><h1 id={id + "title"}>{t("افتح تحليلات المتاجر", "Open the store analytics")}</h1>
        <p>{t("احصل على بيانات تفصيلية تساعدك على اتخاذ قرار استثماري أدق وأكثر ذكاءً", "Get detailed figures for a more exact and smarter investment decision")}</p></div>
      <ul className={css.shown}>{shown.map(([Icon, label]) => <li key={label}><Icon size={20} aria-hidden="true" />{label}</li>)}</ul>
      <p className={css.small}>{t("يختار كل متجر ما يشاركه من أرقامه، فقد يبقى بعضها مغلقًا.", "Each store chooses which figures it shares, so some can stay closed.")}</p>

      <div className={css.choose}><h2>{t("اختر الباقة المناسبة لك", "Choose the plan that suits you")}</h2>
        <fieldset disabled={!!busy}><legend className="spoken">{t("مدة الباقة", "Length of the plan")}</legend>{([["month", t("شهرية", "Monthly")], ["year", t("سنوية", "Yearly")]] as const).map(([value, label]) =>
          <label key={value}><input className="spoken" type="radio" name={id + "period"} checked={period === value} onChange={() => setPeriod(value)} />{label}</label>)}</fieldset></div>
      <p className={css.note}><Info size={16} aria-hidden="true" /><span>{undecided && t("لم تُحدَّد الأسعار بعد. ", "The prices are not decided yet. ")}{t("لا تدفع شيئًا الآن.", "You pay nothing now.")}</span></p>
      {current && <p className={css.now}>{current.endsOn ? t(`أوقفت باقة «${named(current.planId)}». تنتهي يوم ${day(current.endsOn, lang)}.`, `You stopped the ${named(current.planId)} plan. It ends on ${day(current.endsOn, lang)}.`)
        : current.nextPlanId && current.renewsOn ? t(`تنتقل إلى باقة «${named(current.nextPlanId)}» (${current.nextPeriod === "year" ? "سنوية" : "شهرية"}) يوم ${day(current.renewsOn, lang)}.`, `You move to the ${named(current.nextPlanId)} plan (${current.nextPeriod === "year" ? "yearly" : "monthly"}) on ${day(current.renewsOn, lang)}.`)
          : t(`باقتك الآن: «${named(current.planId)}».`, `Your plan now: ${named(current.planId)}.`)}</p>}
      <p className={css.said} role={said && said !== "saved" ? "alert" : "status"}>{said && words(said)}</p>

      {plans.length ? <ul className={css.plans}>{plans.map(plan => {
        const price = period === "month" ? plan.monthlyMinor : plan.yearlyMinor, mine = plan.id === current?.planId, runs = mine && period === current!.period;
        // Choosing the plan that runs now again takes back a change or a stop.
        const same = runs && !current!.nextPlanId && !current!.endsOn, comes = current?.nextPlanId === plan.id && current.nextPeriod === period;
        return <li key={plan.id} data-mine={mine || undefined}>
          <h3>{name(plan)}{mine ? <span>{t("باقتك الحالية", "Your plan")}</span> : plan.recommended && <span>{t("موصى بها", "Recommended")}</span>}</h3>
          <p className={css.price}>{price ? <><bdi>{money(price, lang)}</bdi> <small>{period === "month" ? t("كل شهر", "every month") : t("كل سنة", "every year")}</small></> : t("السعر لم يُحدَّد بعد", "Price not set yet")}</p>
          <ul>{(lang === "ar" ? plan.featuresAr : plan.featuresEn).map(feature => <li key={feature}><Check size={16} aria-hidden="true" />{feature}</li>)}</ul>
          <button type="button" className={same || comes ? look.soft : look.main} aria-disabled={same || comes || !!busy || undefined} onClick={() => { if (!same && !comes) void change({ action: "choose", planId: plan.id, period }); }}>
            {busy === plan.id ? t("جارٍ الحفظ…", "Saving…") : same ? t("هذه باقتك", "This is your plan") : comes ? t("اخترتها", "Already chosen") : runs ? t(`ابقَ على ${name(plan)}`, `Stay on ${name(plan)}`) : t(`اختر ${name(plan)}`, `Choose ${name(plan)}`)}</button></li>;
      })}</ul> : <p className={css.now}>{t("لا توجد باقات متاحة الآن.", "No plans are offered at the moment.")}</p>}
      {current && !current.endsOn && <button type="button" className={css.stop} aria-disabled={!!busy || undefined} onClick={() => { if (!busy) setAsking(true); }}>{busy === "stop" ? t("جارٍ الإيقاف…", "Stopping…") : t("إيقاف الباقة", "Stop the plan")}</button>}

      {asking && current && <dialog ref={question} className={look.window + " " + css.question} aria-labelledby={id + "ask"} aria-describedby={id + "why"} onClose={() => setAsking(false)}>
        <h2 id={id + "ask"}>{t(`إيقاف باقة «${named(current.planId)}»؟`, `Stop the ${named(current.planId)} plan?`)}</h2>
        <p id={id + "why"}>{current.renewsOn ? t(`تبقى مفتوحة حتى ${day(current.renewsOn, lang)}، وتستطيع التراجع قبل ذلك.`, `It stays open until ${day(current.renewsOn, lang)}, and you can take this back before then.`) : t("تبقى مفتوحة حتى آخر يوم فيها.", "It stays open until its last day.")}</p>
        <div className={look.acts}><button type="button" data-safe className={look.soft} onClick={() => question.current?.close()}>{t("إبقاء الباقة", "Keep the plan")}</button>
          <button type="button" className={look.main} onClick={() => { question.current?.close(); void change({ action: "stop" }); }}>{t("إيقاف الباقة", "Stop the plan")}</button></div>
      </dialog>}
    </section>
  );
}
