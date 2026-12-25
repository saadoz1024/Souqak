"use client";
// The settings of an investor: /investor/settings, from the drawing investor-1 with only what the server keeps of a person. The boxes and
// their rules are those of the person's account page (lib/my-account.ts), the look is that of the other settings.
import { UserRound } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { FieldErrors } from "../../lib/checkout";
import { savePerson, type Kept } from "../../lib/investor-settings";
import { problemWords, profileChanges, profileDraft, profileFieldWords, rebaseDraft, type ProfileDraft } from "../../lib/my-account";
import type { Profile } from "../../lib/server/profile";
import { about, Card, Field, goTo, Head, SaveBar, useSaving } from "./settings";
import css from "./business-settings.module.css";
import shared from "./settings.module.css";

const birth = ["day", "month", "year"] as const;

/** `places`: the countries that the server takes, with their names in the language of the page. */
export function InvestorSettings({ lang, account, profile, places }: { lang: Locale; account: string; profile: Profile; places: { code: string; name: string }[] }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [seen, setSeen] = useState(profile), [draft, setDraft] = useState(() => profileDraft(profile)), [wrong, setWrong] = useState<FieldErrors>({}), [said, setSaid] = useState("");
  const typed = JSON.stringify(draft) !== JSON.stringify(profileDraft(seen)), saving = useSaving(typed);
  const months = Array.from({ length: 12 }, (_, at) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, at)));

  const set = (name: keyof ProfileDraft) => (event: { target: { value: string } }) => {
    const { value } = event.target, field = (birth as readonly string[]).includes(name) ? "birthDate" : name;
    setDraft(now => ({ ...now, [name]: value }));
    if (wrong[field]) setWrong(Object.fromEntries(Object.entries(wrong).filter(([other]) => other !== field)));
  };
  const error = (name: string) => wrong[name] ? profileFieldWords(name, wrong[name], lang) : undefined;
  const show = (found: FieldErrors) => {
    setWrong(found);
    const first = ["fullName", "country", "language", "birthDate"].find(name => found[name]);
    if (first) goTo("person-" + (first === "birthDate" ? "day" : first));
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    const checked = profileChanges(seen, draft);
    if ("errors" in checked) {
      saving.say("invalid");
      setSaid(problemWords({ problem: "invalid" }, "profile", lang));
      return show(checked.errors);
    }
    let kept: Kept | undefined;
    await saving.run(async () => {
      kept = await savePerson(account, seen, checked.changes);
      return kept.trouble ? { ok: false, code: kept.trouble.problem, fields: {} } : { ok: true, value: kept.now };
    });
    if (!kept) return;
    const { now, trouble, read } = kept;
    setSeen(now);
    // What was typed and is not saved stays as it is: after a refusal, and while this was being saved.
    setDraft(there => !trouble && there === draft ? profileDraft(now) : rebaseDraft(seen, there, now));
    if (trouble) setSaid(problemWords(trouble, "profile", lang, read));
    show(trouble?.fields ?? {});
  }

  const choose = <option value="">{t("اختر", "Choose")}</option>, day = error("birthDate");
  const part = (name: typeof birth[number], label: string, box: React.ReactNode) => (
    <div className={shared.group}><label htmlFor={"person-" + name}>{label}</label><div className={shared.box} data-wrong={day ? "" : undefined}>{box}</div></div>
  );
  const marks = (name: typeof birth[number]) => ({ id: "person-" + name, value: draft[name], onChange: set(name), "aria-invalid": day ? true : undefined, "aria-describedby": (day ? "person-birth-error " : "") + "person-birth-hint" });

  return (
    <div className={shared.page}>
      <form className={css.form} onSubmit={save} noValidate>
        <Head title={t("بياناتك", "Your details")} sub={t("بيانات حسابك في سوقك. هي نفسها في كل أعمالك.", "The details of your Souqak account. They are the same in all your businesses.")} />
        <div className={css.cards}>
          <Card id="person" icon={UserRound} title={t("المعلومات الشخصية", "Personal information")} sub={t("اسمك وبلدك ولغتك", "Your name, country and language")}>
            <div className={shared.fields}>
              <Field id="person-fullName" label={t("الاسم الكامل", "Full name")} error={error("fullName")}>
                <input {...about("person-fullName", error("fullName"))} dir="auto" autoComplete="name" maxLength={200} value={draft.fullName} onChange={set("fullName")} />
              </Field>
              <Field id="person-country" label={t("الدولة/المنطقة", "Country/region")} error={error("country")}>
                <select {...about("person-country", error("country"))} autoComplete="country" value={draft.country} onChange={set("country")}>
                  {!seen.country && choose}
                  {places.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                </select>
              </Field>
              <Field id="person-language" label={t("اللغة المفضلة", "Preferred language")} error={error("language")}>
                <select {...about("person-language", error("language"))} value={draft.language} onChange={set("language")}>
                  {!seen.language && choose}
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </select>
              </Field>
              <fieldset className={css.birth}>
                <legend>{t("تاريخ الميلاد", "Date of birth")}</legend>
                <div>
                  {part("day", t("اليوم", "Day"), <input {...marks("day")} dir="ltr" inputMode="numeric" autoComplete="bday-day" maxLength={2} />)}
                  {part("month", t("الشهر", "Month"), <select {...marks("month")} autoComplete="bday-month"><option value="">{t("اختر", "Choose")}</option>{months.map((name, at) => <option key={name} value={String(at + 1)}>{name}</option>)}</select>)}
                  {part("year", t("السنة", "Year"), <input {...marks("year")} dir="ltr" inputMode="numeric" autoComplete="bday-year" maxLength={4} />)}
                </div>
                {day && <p className={shared.error} id="person-birth-error">{day}</p>}
                <p className={shared.hint} id="person-birth-hint">{t("اختياري. بالتاريخ الميلادي.", "Optional.")}</p>
              </fieldset>
            </div>
          </Card>
        </div>
        <div className={css.bar}><SaveBar lang={lang} saving={{ ...saving, done: saving.done && !typed }} label={t("حفظ التعديلات", "Save changes")} /></div>
        <div className={css.said}>
          {saving.trouble && <p className={shared.wrong} role="alert">{said}{saving.trouble === "signed_out" && <> <a href="/sign-in" target="_blank" rel="noreferrer">{t("تسجيل الدخول", "Sign in")}</a></>}</p>}
        </div>
      </form>
    </div>
  );
}
