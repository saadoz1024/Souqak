"use client";
// The step page of registering and recovery and its parts: W013 to W021, V003 and V004. The vendor's later steps have the
// same header, line, card and fields. A field shows its own error; what is typed belongs to the page that uses it.
import { useRouter } from "next/navigation";
import { type ClipboardEvent, type ComponentProps, type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { counted, countryName, folded, namedCountries, onlyDigits, shortCode, waitWords } from "../../lib/register";
import css from "./register-steps.module.css";
import wall from "./sign-in.module.css";

const shapes = {
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  alert: <><circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  arrow: <path d="M5 12h14m-7-7 7 7-7 7" />,
  mail: <><rect x="3" y="5" width="18" height="15" rx="4" /><path d="m7 9.5 5 3.5 5-3.5" /></>,
  edit: <><path d="M4 20l1-5L16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19l-5 1Z" /><path d="m14 6 4 4" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4 4" /></>,
};
function Icon({ name, size = 20 }: { name: keyof typeof shapes; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}
/** The plain flags of the approved page. */
const flags = {
  en: <><path fill="#fff" d="M0 0h20v14H0z" /><path d="M0 1h20M0 5h20M0 9h20M0 13h20" stroke="#c8313e" strokeWidth="2" /><path fill="#3c4a8c" d="M0 0h9v8H0z" /></>,
  ar: <><path fill="#1b7a43" d="M0 0h20v14H0z" /><path d="M5 10h10" stroke="#fff" strokeWidth="1.4" /></>,
};
const Flag = ({ of }: { of: Locale }) => <svg viewBox="0 0 20 14" width="20" height="14" aria-hidden="true">{flags[of]}</svg>;

const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

/** The step of a page that keeps everything in memory. The browser's Back button goes one step back instead of leaving. */
export function useStep<Step extends string>(first: Step): [step: Step, go: (next: Step) => void, moved: boolean] {
  const [step, setStep] = useState(first);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    // After a reload nothing that was typed is left, so the page starts again.
    history.replaceState({ ...history.state, souqakStep: first }, "");
    const back = (event: PopStateEvent) => {
      const to = (event.state as { souqakStep?: Step } | null)?.souqakStep;
      if (to) { setMoved(true); setStep(to); }
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [first]);
  return [step, next => {
    history.pushState({ souqakStep: next }, "");
    setMoved(true);
    setStep(next);
    scrollTo(0, 0);
  }, moved];
}

/** Header, "Step 2 of 4", the language and the line under them. `tinted` is the grey page of the recovery. */
export function StepPage({ lang, steps, tinted = false, children }: {
  lang: Locale; steps?: readonly [at: number, of: number]; tinted?: boolean; children: ReactNode;
}) {
  const router = useRouter();
  const t = say(lang), next = lang === "ar" ? "en" : "ar";
  return (
    <div className={tinted ? css.page + " " + css.tinted : css.page}>
      <header className={steps ? css.header + " " + css.counted : css.header}>
        <a className={css.brand} href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}><img src="/design/logo.svg" alt="" /></a>
        {steps && <p className={css.pill}>{t("الخطوة", "Step")} <bdi>{steps[0]}</bdi> {t("من", "of")} <bdi>{steps[1]}</bdi></p>}
        <button type="button" className={css.language} lang={next === "ar" ? "ar" : undefined} dir={next === "ar" ? "rtl" : undefined} onClick={() => {
          document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
          router.refresh();
        }}>
          <Flag of={next} /><span>{t("الإنجليزية", "العربية")}</span>
          <svg className={css.caret} viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><path d="M0 0h10L5 6z" fill="currentColor" /></svg>
        </button>
      </header>
      {steps && <div className={css.progress} aria-hidden="true"><span style={{ inlineSize: `${steps[0] / steps[1] * 100}%` }} /></div>}
      <main className={css.main}>{children}</main>
    </div>
  );
}

// The approved wall of the sign-in page: a product with its place in the tile, or a photo that fills it.
const tiles: [string, string?][] = [
  ["produce", "o1"], ["market"], ["living"], ["chair", "o2"], ["dairy", "o3"],
  ["bags"], ["cup"], ["hoodie", "o4"], ["chair", "o5"], ["cases"],
];
/** The page with the picture wall, W016. Its measures are those of the sign-in page. */
export function SplitPage({ children }: { children: ReactNode }) {
  return (
    <div className={wall.split + " " + css.colours}>
      <main className={wall.main}>{children}</main>
      <div className={wall.wall} aria-hidden="true"><div className={wall.grid}>
        {tiles.map(([picture, place], i) => (
          <div key={i} className={place ? wall.product : wall.photo}><img className={place && wall[place]} src={`/design/${picture}.webp`} alt="" loading="lazy" /></div>
        ))}
      </div></div>
    </div>
  );
}
/** The purple square with our mark over the title. */
export const Mark = ({ lang }: { lang: Locale }) => (
  <a className={wall.mark} href="/" aria-label={say(lang)("سوقك، الصفحة الرئيسية", "Souqak, home page")}><img src="/design/sign-in-demo/mark.webp" alt="" width="34" height="37" /></a>
);

/** The white card with its title. With `onSubmit` it is a form, which never writes what is typed into the address. `moved` takes
 * the keyboard and the screen reader to the title of a step that has just opened. `width` is the widest line under the title. */
export function Card({ title, lead, width, size, moved = false, picture, onSubmit, children }: {
  title: ReactNode; lead: ReactNode; width?: number; size?: "wide" | "entry" | "small"; moved?: boolean; picture?: ReactNode;
  onSubmit?: () => void; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (moved) heading.current?.focus(); }, [moved]);
  const inside = <>
    {picture}
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    <p className={css.lead} style={{ maxInlineSize: width }}>{lead}</p>
    {children}
  </>;
  const look = css.card + (size ? " " + css[size] : "");
  return onSubmit
    ? <form className={look} method="post" noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>{inside}</form>
    : <div className={look}>{inside}</div>;
}

/** `busy` keeps the button in place and stops a second press. `end` is the small button at the end of a wide card. */
export function Press({ soft = false, busy = false, end = false, className = "", ...rest }: ComponentProps<"button"> & { soft?: boolean; busy?: boolean; end?: boolean }) {
  return <button type="submit" {...rest} aria-disabled={busy || undefined} className={`${css.button} ${soft ? css.soft : ""} ${end ? css.end : ""} ${className}`}
    onClick={event => busy ? event.preventDefault() : rest.onClick?.(event)} />;
}
export const Onward = ({ soft = false, ...rest }: ComponentProps<"a"> & { soft?: boolean }) => <a {...rest} className={`${css.button} ${soft ? css.soft : ""}`} />;
/** The words of a button that leads on, with an arrow in the direction of reading. */
export const Forward = ({ children }: { children: ReactNode }) => <><span>{children}</span><span className={css.arrow}><Icon name="arrow" size={16} /></span></>;
/** Two buttons side by side. */
export const Pair = ({ children }: { children: ReactNode }) => <div className={css.pair}>{children}</div>;
export const Links = ({ children }: { children: ReactNode }) => <p className={css.links}>{children}</p>;
export const Hint = ({ children, id }: { children: ReactNode; id?: string }) => <p className={css.hint} id={id} role="status">{children}</p>;

/** What went wrong with the whole step. It is read out when it appears. */
export function Trouble({ children }: { children: ReactNode }) {
  return <div role="alert">{children ? <p className={css.message + " " + css.trouble}><span>{children}</span><Icon name="alert" size={16} /></p> : null}</div>;
}

type Common = { id: string; label: ReactNode; error?: string; /** Stands under the field until there is an error. */ note?: string };
type Typed = Common & { value: string; onChange: (value: string) => void };
const said = ({ id, error, note }: Common) => error ? `${id}-error` : note ? `${id}-note` : undefined;
const Under = ({ id, error, note }: Common) => error
  ? <p className={css.message} id={`${id}-error`}><span>{error}</span><Icon name="alert" size={16} /></p>
  : note ? <p className={css.note} id={`${id}-note`}>{note}</p> : null;
const box = (error?: string) => error ? css.control + " " + css.wrong : css.control;

export function TextField({ id, label, error, note, value, onChange, before, ...rest }: Typed & { before?: ReactNode }
  & Omit<ComponentProps<"input">, "id" | "value" | "onChange">) {
  const words = { id, label, error, note };
  return (
    <div className={css.field}>
      <label htmlFor={id}>{label}</label>
      <div className={box(error)}>
        {before}
        <input type="text" placeholder=" " {...rest} id={id} name={id} value={value} onChange={event => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={said(words)} />
      </div>
      <Under {...words} />
    </div>
  );
}

export function EmailField({ lang, ...rest }: Omit<Typed, "id" | "label"> & { lang: Locale }) {
  const t = say(lang);
  return <TextField {...rest} id="email" label={t("البريد الإلكتروني", "Email")} type="email" inputMode="email" autoComplete="username"
    autoCapitalize="none" spellCheck={false} placeholder={t("أدخل بريدك الإلكتروني", "Enter your email")} />;
}

/** A Saudi mobile number. The country's code stands before it and is not typed. */
export function PhoneField({ lang, ...rest }: Omit<Typed, "id" | "label"> & { lang: Locale }) {
  const t = say(lang);
  return <TextField {...rest} id="phone" label={t("رقم الهاتف", "Phone number")} type="tel" inputMode="tel" autoComplete="tel-national"
    placeholder={t("أدخل رقمك", "Enter your number")} before={<span className={css.prefix}><Flag of="ar" /><bdi dir="ltr">+966</bdi></span>} />;
}

/** `again` is the second box for the same new password. */
export function PasswordField({ lang, again = false, ...rest }: Omit<Typed, "id" | "label"> & { lang: Locale; again?: boolean }) {
  const [shown, setShown] = useState(false);
  const t = say(lang), id = again ? "again" : "password", words = { id, label: "", error: rest.error, note: rest.note };
  return (
    <div className={css.field}>
      <label htmlFor={id}>{again ? t("أعد الإدخال", "Enter it again") : t("كلمة المرور", "Password")}</label>
      <div className={box(rest.error)}>
        <input id={id} name={id} type={shown ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" spellCheck={false}
          className={shown ? css.secret + " " + css.shown : css.secret} placeholder={t("أدخل كلمة المرور الخاصة بك", "Enter your password")}
          value={rest.value} onChange={event => rest.onChange(event.target.value)} aria-invalid={rest.error ? true : undefined} aria-describedby={said(words)} />
        <button type="button" className={css.eye} aria-pressed={shown} onClick={() => setShown(!shown)}
          aria-label={again ? t("إظهار كلمة المرور المعادة", "Show the repeated password") : t("إظهار كلمة المرور", "Show password")}><Icon name="eye" /></button>
      </div>
      <Under {...words} />
    </div>
  );
}

/** The system's own list, for a few choices. */
export function SelectField({ id, label, error, note, value, onChange, children }: Typed & { children: ReactNode }) {
  const words = { id, label, error, note };
  return (
    <div className={css.field}>
      <label htmlFor={id}>{label}</label>
      <div className={box(error)}>
        <select id={id} name={id} value={value} className={value ? undefined : css.empty} onChange={event => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={said(words)}>{children}</select>
        <span className={css.chevron}><Icon name="chevron" size={16} /></span>
      </div>
      <Under {...words} />
    </div>
  );
}

export function LanguageField({ lang, ...rest }: Omit<Typed, "id" | "label"> & { lang: Locale }) {
  const t = say(lang);
  return <SelectField {...rest} id="language" label={t("اللغة المفضلة", "Preferred language")}>
    <option value="en">{t("الإنجليزية", "English")}</option><option value="ar">{t("العربية", "Arabic")}</option>
  </SelectField>;
}

/** All countries, in a list that opens with a search field. `codes` come from the server, the names from the browser. */
export function CountryField({ lang, codes, error, note, value, onChange }: Omit<Typed, "id" | "label"> & { lang: Locale; codes: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const button = useRef<HTMLButtonElement>(null), list = useRef<HTMLUListElement>(null);
  const t = say(lang), id = "country", words = { id, label: "", error, note };
  const all = useMemo(() => open ? namedCountries(codes, lang) : [], [open, codes, lang]);
  const found = useMemo(() => all.filter(country => country.words.includes(folded(query))), [all, query]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at, found]);

  const show = () => {
    setQuery("");
    setAt(Math.max(0, namedCountries(codes, lang).findIndex(({ code }) => code === value)));
    setOpen(!open);
  };
  const close = () => { setOpen(false); button.current?.focus(); };
  const choose = (code: string | undefined) => { if (code) { onChange(code); close(); } };
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key];
    if (step) setAt(Math.max(0, Math.min(found.length - 1, at + step)));
    else if (event.key === "Enter") choose(found[at]?.code);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className={css.field} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <span className={css.label} id={`${id}-label`}>{t("الدولة/المنطقة", "Country/region")}</span>
      <div className={box(error)}>
        <button ref={button} type="button" id={id} className={value ? css.picker : css.picker + " " + css.empty} aria-haspopup="listbox" aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`} aria-describedby={said(words)} onClick={show}
          onKeyDown={event => { if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); show(); } }}>
          <span id={`${id}-value`}>{value ? countryName(value, lang) : t("اختر الدولة", "Choose a country")}</span>
        </button>
        <span className={css.chevron}><Icon name="chevron" size={16} /></span>
      </div>
      {open && (
        <div className={css.panel}>
          <div className={css.look}>
            <Icon name="search" size={18} />
            <input type="text" role="combobox" autoFocus autoComplete="off" spellCheck={false} value={query} placeholder={t("ابحث عن دولة", "Search for a country")}
              aria-label={t("ابحث عن دولة", "Search for a country")} aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list"
              aria-activedescendant={found[at] ? `${id}-${found[at].code}` : undefined}
              onChange={event => { setQuery(event.target.value); setAt(0); }} onKeyDown={keys} />
          </div>
          <ul ref={list} role="listbox" id={`${id}-list`} aria-labelledby={`${id}-label`}>
            {found.map(({ code, name }, index) => (
              <li key={code} id={`${id}-${code}`} role="option" aria-selected={code === value} className={index === at ? css.now : undefined}
                // The search field keeps the keyboard.
                onMouseDown={event => event.preventDefault()} onClick={() => choose(code)}>
                <span>{name}</span>{code === value && <Icon name="check" size={16} />}
              </li>
            ))}
          </ul>
          <p className={found.length ? css.spoken : css.none} role="status">{found.length
            ? t(`عدد النتائج: ${found.length}`, `Results: ${found.length}`) : t("لا توجد دولة بهذا الاسم.", "There is no country with this name.")}</p>
        </div>
      )}
      <Under {...words} />
    </div>
  );
}

export type Birth = { year: string; month: string; day: string };
/** Three small boxes, as approved. Nobody has to answer. */
export function BirthField({ lang, value, onChange, error }: { lang: Locale; value: Birth; onChange: (value: Birth) => void; error?: string }) {
  const t = say(lang);
  return (
    <fieldset className={css.group} aria-describedby={error && "birthDate-error"}>
      <legend className={css.label}>{t("تاريخ الميلاد (اختياري)", "Date of birth (optional)")}</legend>
      <div className={css.date}>
        {([["year", t("السنة", "Year"), 4, "bday-year"], ["month", t("الشهر", "Month"), 2, "bday-month"], ["day", t("التاريخ", "Day"), 2, "bday-day"]] as const)
          .map(([name, label, longest, complete]) => (
            <input key={name} id={name === "year" ? "birthDate" : `birth-${name}`} type="text" inputMode="numeric" autoComplete={complete} aria-label={label} placeholder={label}
              className={error ? css.wrong : undefined} aria-invalid={error ? true : undefined} value={value[name]}
              onChange={event => onChange({ ...value, [name]: onlyDigits(event.target.value).slice(0, longest) })} />
          ))}
      </div>
      <Under id="birthDate" label="" error={error} />
    </fieldset>
  );
}

/** The address that the code went to. */
export function SentTo({ lang, email, onEdit }: { lang: Locale; email: string; onEdit: () => void }) {
  return (
    <div className={css.mail}>
      <Icon name="mail" /><bdi dir="ltr">{email}</bdi>
      <button type="button" aria-label={say(lang)("تغيير البريد الإلكتروني", "Change the email")} onClick={onEdit}><Icon name="edit" /></button>
    </div>
  );
}

/** One field over the drawn boxes: pasting, the phone's offer to fill the code and screen readers work as in any other field. */
export function CodeField({ lang, digits, value, onChange, error }: Omit<Typed, "id" | "label"> & { lang: Locale; digits: number }) {
  const input = useRef<HTMLInputElement>(null);
  /** The box that the next digit goes into. Null when the keyboard is elsewhere, -1 when more than one is chosen. */
  const [at, setAt] = useState<number | null>(null);
  const t = say(lang), words = { id: "code", label: "", error };
  // One digit stays chosen, so that typing replaces it.
  const goTo = (box: number) => {
    const field = input.current!, start = Math.max(0, Math.min(box, field.value.length, digits - 1)), end = Math.min(start + 1, field.value.length);
    if (field.selectionStart !== start || field.selectionEnd !== end) field.setSelectionRange(start, end);
    setAt(start);
  };
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    const pasted = shortCode(event.clipboardData.getData("text"), digits), start = input.current!.selectionStart ?? 0;
    if (pasted) onChange(pasted.length === digits ? pasted : (value.slice(0, start) + pasted + value.slice(start + pasted.length)).slice(0, digits));
  };
  return (
    <div className={css.code}>
      <label className={css.spoken} htmlFor="code">{t(`رمز التحقق من ${counted(digits, "digits", lang)}`, `Code of ${counted(digits, "digits", lang)}`)}</label>
      <div className={css.boxes} dir="ltr">
        <input ref={input} id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" value={value}
          aria-invalid={error ? true : undefined} aria-describedby={said(words)} onPaste={paste}
          onChange={event => onChange(shortCode(event.target.value, digits))}
          onSelect={event => {
            const { selectionStart, selectionEnd } = event.currentTarget;
            if (selectionEnd! - selectionStart! > 1) setAt(-1);
            else goTo(selectionStart!);
          }}
          onClick={event => {
            const { left, width } = event.currentTarget.getBoundingClientRect();
            goTo(Math.floor((event.clientX - left) / width * digits));
          }}
          onKeyDown={event => {
            const step = event.shiftKey || event.ctrlKey || event.metaKey ? 0 : { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (step) { event.preventDefault(); goTo(event.currentTarget.selectionStart! + step); }
          }}
          onBlur={() => setAt(null)} />
        {Array.from({ length: digits }, (_, i) => (
          <span key={i} aria-hidden="true" className={[css.digit, error && css.wrong, value[i] && css.filled, at === -1 ? value[i] && css.now
            : at === null ? i === value.length && css.next : i === at && css.now].filter(Boolean).join(" ")}>{value[i]}</span>
        ))}
      </div>
      <Under {...words} />
    </div>
  );
}

/** The code of a recovery mail has 64 characters, so it is pasted and stands on more than one line. */
export function LongCodeField({ lang, value, onChange, error, note }: Omit<Typed, "id" | "label"> & { lang: Locale }) {
  const t = say(lang), words = { id: "code", label: "", error, note };
  return (
    <div className={css.field}>
      <label htmlFor="code">{t("الرمز الذي وصلك بالبريد", "The code from the mail")}</label>
      <div className={box(error) + " " + css.area}>
        <textarea id="code" name="code" rows={3} dir={value ? "ltr" : undefined} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
          placeholder={t("الصق الرمز هنا", "Paste the code here")} value={value} onChange={event => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={said(words)}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
      </div>
      <Under {...words} />
    </div>
  );
}

const restOf = (sent: number) => Math.max(0, Math.ceil((sent + 60_000 - Date.now()) / 1000));
/** Asks for one more mail. The server sends only a few in an hour, so the button rests for a minute after each. */
export function SendAgain({ lang, busy, sent, onSend }: { lang: Locale; busy: boolean; /** When the last mail went out. */ sent: number; onSend: () => void }) {
  const [left, setLeft] = useState(() => restOf(sent));
  useEffect(() => {
    setLeft(restOf(sent));
    const clock = setInterval(() => {
      const seconds = restOf(sent);
      setLeft(seconds);
      if (!seconds) clearInterval(clock);
    }, 500);
    return () => clearInterval(clock);
  }, [sent]);
  const t = say(lang);
  return (
    <Press type="button" soft className={css.again} busy={busy || left > 0} onClick={onSend}>
      {left > 0 ? `${t("إعادة إرسال الرمز بعد", "Send the code again in")} ${waitWords(left * 1000, lang)}` : t("إعادة إرسال الرمز", "Send the code again")}
    </Press>
  );
}
