import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Gift, Minus, Package, Package2, Zap } from "lucide-react";
import type { Locale } from "../../lib/catalog";
import { lengthOf } from "../../lib/manufacturing-text";
import { errorWords, type DraftForm, type StepProps } from "../../lib/supplier-manufacturing-draft";
import { deliveryDayLimit, deliveryNoteLimit, readDay } from "../../lib/supplier-manufacturing-delivery";
import { RadioCard, RadioCardItem } from "../vendor-onboarding/radio-card";
import { DraftField } from "./supplier-manufacturing-field";
import { leaves } from "./question";
import base from "./supplier-quote-form.module.css";
import shared from "./supplier-manufacturing.module.css";
import css from "./supplier-manufacturing-delivery.module.css";

export const deliveryOpen = true;
const labels = {
  wishedOn: ["تاريخ التسليم المرغوب", "Preferred delivery date"],
  speed: ["سرعة التسليم المفضّلة", "Preferred delivery speed"],
  packaging: ["التغليف", "Packaging"],
  requirements: ["متطلبات التسليم والتغليف", "Delivery and packaging requirements"],
} as const;
const blank = ["غير محدد", "Not specified"] as const;
const speeds = {
  "": blank,
  economy: ["اقتصادية", "Economy"],
  normal: ["عادية", "Standard"],
  fast: ["سريعة", "Expedited"],
} as const;
const packages = {
  "": blank,
  none: ["بدون تغليف مخصص", "No custom packaging"],
  custom: ["تغليف مخصص", "Custom packaging"],
  basic: ["تغليف أساسي", "Basic packaging"],
} as const;
const speedsHelp = {
  "": null,
  economy: ["عندما يكون الموعد مرنًا", "When timing is flexible"],
  normal: ["للتسليم بالسرعة المعتادة", "For a typical delivery pace"],
  fast: ["عندما يكون التسليم أولوية", "When timing is a priority"],
} as const;
const packagesHelp = {
  "": null,
  none: ["لا تحتاج إلى تغليف خاص", "No special packaging needed"],
  custom: ["تغليف بمتطلبات خاصة", "Packaging with specific requirements"],
  basic: ["تغليف المصنع القياسي", "The factory’s standard packaging"],
} as const;
const choiceIcons = {
  speed: { "": Minus, economy: Clock3, normal: CalendarDays, fast: Zap },
  packaging: { "": Minus, none: Package, custom: Gift, basic: Package2 },
};
const choiceHelp = {
  speed: ["اختر سرعة التسليم التي تفضّلها أو اتركها غير محددة.", "Choose a delivery speed or leave it unspecified."],
  packaging: ["اختر «بدون تغليف مخصص» إذا كان هذا تفضيلك.", "Choose “No custom packaging” if that is your preference."],
} as const;
type Words = readonly [string, string];
const words = (lang: Locale, copy: Words) => copy[lang === "ar" ? 0 : 1];
const dateAt = (iso: string) => new Date(iso + "T00:00:00Z");
const isoAt = (date: Date) => date.toISOString().slice(0, 10);
const shiftDay = (iso: string, amount: number) => {
  const date = dateAt(iso);
  date.setUTCDate(date.getUTCDate() + amount);
  return isoAt(date);
};
const prettyDay = (iso: string, lang: Locale) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-GB", {
  calendar: "gregory", timeZone: "UTC", day: "numeric", month: "long", year: "numeric",
}).format(dateAt(iso));

export function DeliveryStep({ lang, form, errors, day, edit, report }: StepProps) {
  const t = (ar: string, en: string) => words(lang, [ar, en]);
  const [raw, setRaw] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null), calendarPanel = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  const direction = lang === "ar" ? "rtl" : "ltr";
  const Prior = lang === "ar" ? ChevronRight : ChevronLeft;
  const Later = lang === "ar" ? ChevronLeft : ChevronRight;
  const selected = form.wishedOn;
  const pastSaved = !!selected && selected === day.savedWish && selected < day.today;
  useLayoutEffect(() => {
    if (focusDay.current && active) {
      focusDay.current = false;
      calendarPanel.current?.querySelector<HTMLElement>(`[data-day="${active}"]`)?.focus();
    }
  }, [active, month]);

  function typeDate(value: string) {
    setRaw(value);
    const parsed = readDay(value);
    edit({ wishedOn: parsed === "invalid" ? "" : parsed }, "wishedOn");
    report("wishedOn", parsed === "invalid" ? "invalid" : null);
  }
  function closeCalendar() {
    if (calendarPanel.current) leaves(calendarPanel.current);
    setMonth(null);
    setActive(null);
    input.current?.focus();
  }
  function chooseDate(value: string) {
    typeDate(value);
    closeCalendar();
  }
  function showDay(iso: string, focus: boolean) {
    const available = iso < day.today ? day.today : iso > deliveryDayLimit ? deliveryDayLimit : iso;
    focusDay.current = focus;
    setActive(available);
    setMonth(available.slice(0, 7));
  }
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, iso: string) {
    const weekday = dateAt(iso).getUTCDay();
    const offsets: Partial<Record<string, number>> = {
      ArrowLeft: lang === "ar" ? 1 : -1, ArrowRight: lang === "ar" ? -1 : 1,
      ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    };
    const offset = offsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const next = shiftDay(iso, offset);
    if (next !== iso && next >= day.today && next <= deliveryDayLimit) showDay(next, true);
  }
  function choices<K extends "speed" | "packaging">(
    field: K,
    options: Record<DraftForm[K], Words>,
    icons: Record<DraftForm[K], typeof Minus>,
    descriptions: Record<DraftForm[K], Words | null>,
  ) {
    const label = "draft-" + field, error = errors[field];
    return (
      <div className={base.wide}>
        <p id={label + "-label"} className={css.panelTitle}>{words(lang, labels[field])}</p>
        <p id={label + "-help"} className={css.help}>{words(lang, choiceHelp[field])}</p>
        <RadioCard id={label} className={css.options} aria-labelledby={label + "-label"}
          aria-invalid={error ? true : undefined} aria-describedby={label + "-help" + (error ? " " + label + "-error" : "")}
          dir={direction} value={form[field] || "unset"}
          onValueChange={value => edit({ [field]: value === "unset" ? "" : value }, field)}>
          {(Object.entries(options) as [DraftForm[K], Words][]).map(([value, copy]) => {
            const Icon: typeof Minus = icons[value];
            const description = descriptions[value];
            const descriptionId = description ? label + "-" + value + "-description" : undefined;
            return (
              <RadioCardItem key={value} className={css.option} value={value || "unset"}
                aria-label={words(lang, copy)} aria-describedby={descriptionId}>
                <span className={css.choice}>
                  <span className={css.radio} />
                  <span className={css.choiceIcon}><Icon size={22} strokeWidth={1.7} aria-hidden="true" /></span>
                  <span>
                    <span className={css.choiceLabel}>{words(lang, copy)}</span>
                    {description && <span id={descriptionId} className={css.choiceDescription}>{words(lang, description)}</span>}
                  </span>
                </span>
              </RadioCardItem>
            );
          })}
        </RadioCard>
        {error && <p id={label + "-error"} className={base.error}>{errorWords(field, error, lang)}</p>}
      </div>
    );
  }
  const first = month ? dateAt(month + "-01") : null;
  const calendar = first && {
    canGoBack: (month ?? "") > day.today.slice(0, 7),
    heading: new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-GB", { calendar: "gregory", timeZone: "UTC", month: "long", year: "numeric" }).format(first),
    cells: Array.from({ length: first.getUTCDay() + new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate() }, (_, index) => {
      const number = index + 1 - first.getUTCDay();
      return number > 0 ? isoAt(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), number))) : "";
    }),
  };
  const move = (offset: number) => first && showDay(isoAt(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1))), false);
  const digits = new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-GB");
  const weekdays = lang === "ar" ? ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  return <>
    <p className={shared.hint}>{t("كل الحقول اختيارية. حفظ المسودة لا يؤكد موعد التسليم أو سرعته.",
      "All fields are optional. Saving a draft does not confirm your delivery date or speed.")}</p>
    <div className={`${base.terms} ${css.terms}`}>
      <DraftField lang={lang} field="wishedOn" label={words(lang, labels.wishedOn)} errors={errors} wide>
        {box => <div onKeyDown={event => {
          if (event.key === "Escape" && month) {
            event.preventDefault();
            closeCalendar();
          }
        }}>
          <span className={`${base.box} ${css.date}`}>
            <input {...box} aria-describedby={[box["aria-describedby"], "draft-wishedOn-help"].filter(Boolean).join(" ")}
              ref={input} type="text" dir="ltr" autoComplete="off" placeholder="YYYY-MM-DD"
              value={raw ?? selected} onChange={event => typeDate(event.target.value)} />
            <button type="button" className={css.iconButton} aria-label={t("تقويم التسليم", "Delivery calendar")}
              aria-expanded={!!month} aria-controls={month ? "delivery-calendar" : undefined}
              onClick={() => month ? closeCalendar() : showDay(selected || day.today, true)}>
              <CalendarDays size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </span>
          <p id="draft-wishedOn-help" className={css.help}>
            {t("أدخل التاريخ بالصيغة YYYY-MM-DD أو اترك الحقل فارغًا.", "Enter the date as YYYY-MM-DD or leave the field blank.")}
          </p>
          {pastSaved && <p className={base.warning}>{t("مضى التاريخ المحفوظ.", "The saved date has passed.")}</p>}
          {calendar && <div ref={calendarPanel} id="delivery-calendar" className={css.calendar}>
            <div className={css.month}>
              <button className={css.iconButton} type="button" aria-label={t("الشهر السابق", "Previous month")}
                disabled={!calendar.canGoBack} onClick={() => move(-1)}><Prior size={20} aria-hidden="true" /></button>
              <b aria-live="polite">{calendar.heading}</b>
              <button className={css.iconButton} type="button" aria-label={t("الشهر التالي", "Next month")}
                disabled={month === deliveryDayLimit.slice(0, 7)} onClick={() => move(1)}><Later size={20} aria-hidden="true" /></button>
            </div>
            <div className={css.days}>
              {weekdays.map(name => <span key={name} aria-hidden="true">{name}</span>)}
              {calendar.cells.map((iso, index) => iso ? (
                <button className={css.day} type="button" key={iso} data-day={iso} disabled={iso < day.today}
                  tabIndex={iso === active ? 0 : -1} onKeyDown={event => moveFocus(event, iso)}
                  aria-label={prettyDay(iso, lang)} aria-pressed={iso === selected}
                  aria-current={iso === day.today ? "date" : undefined} onClick={() => chooseDate(iso)}>
                  {digits.format(Number(iso.slice(-2)))}
                </button>
              ) : <span key={index} />)}
            </div>
            <button className={css.clear} type="button" onClick={() => chooseDate("")}>{t("مسح التاريخ", "Clear date")}</button>
          </div>}
        </div>}
      </DraftField>
      {choices("speed", speeds, choiceIcons.speed, speedsHelp)}
      {choices("packaging", packages, choiceIcons.packaging, packagesHelp)}
      <DraftField lang={lang} field="requirements" label={words(lang, labels.requirements)} errors={errors} wide>
        {box => <>
          <div className={css.notesHelp}>
            <p id="draft-requirements-help" className={css.help}>
              {t("أضف أي متطلبات للجودة أو تعليمات للتغليف.", "Include any quality checks or packing instructions.")}
            </p>
            <small className={css.count} aria-label={t("عدد الأحرف", "Character count")}>
              <bdi>{digits.format(lengthOf(form.requirements.replace(/\r\n?/g, "\n").trim()))} / {digits.format(deliveryNoteLimit)}</bdi>
            </small>
          </div>
          <textarea {...box} aria-describedby={[box["aria-describedby"], "draft-requirements-help"].filter(Boolean).join(" ")}
            rows={3} dir={form.requirements ? "auto" : direction} value={form.requirements}
            placeholder={t("اكتب ملاحظاتك هنا", "Enter your notes")}
            onChange={event => edit({ requirements: event.target.value }, "requirements")} />
        </>}
      </DraftField>
    </div>
  </>;
}

export function DeliveryReview({ lang, form, day }: StepProps) {
  const none = <span className={shared.none}>{words(lang, blank)}</span>;
  const row = (name: keyof typeof labels, value: React.ReactNode) => (
    <div data-line={name}><dt>{words(lang, labels[name])}</dt><dd>{value || none}</dd></div>
  );
  return <>
    {row("wishedOn", form.wishedOn && <>
      <bdi>{prettyDay(form.wishedOn, lang)}</bdi>
      {form.wishedOn === day.savedWish && form.wishedOn < day.today &&
        <p className={base.warning}>{words(lang, ["مضى التاريخ المحفوظ.", "The saved date has passed."])}</p>}
    </>)}
    {row("speed", form.speed && words(lang, speeds[form.speed]))}
    {row("packaging", form.packaging && words(lang, packages[form.packaging]))}
    {row("requirements", form.requirements.trim() && <bdi>{form.requirements.trim()}</bdi>)}
  </>;
}
