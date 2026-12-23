"use client";
// Publishing the website, and its versions. One question at a time in one window; nothing reaches shoppers before the person has seen what goes out.
import { History } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Text } from "../../lib/catalog";
import type { Errors } from "../../lib/field-rules";
import type { SitePage } from "../../lib/site-blocks";
import { publishSite, readDraft, restoreVersion, saveStore, savedWords, showVersion, type Draft, type Refusal, type Site, type StoreProfile, type Version } from "../../lib/site-editor";
import { contactWords, mistakeWords, policyWords } from "../../lib/site-words";
import { changed as stepped, openQuestion } from "../store/question";
import css from "./editor.module.css";
import { useWords } from "./words";

export type Note = { text: string; bad?: boolean } | null;
type Step = { kind: "publish"; site: Site } | { kind: "versions"; site: Site } | { kind: "show"; site: Site; version: Version };

const both = (ar: string, en: string): Text => ({ ar, en });
const refusals: Record<Refusal, Text> = {
  denied: both("ليست لديك صلاحية لهذا. اطلبها من مالك المتجر.", "You do not have the right to do this. Ask the store's owner for it."),
  signed_out: both("انتهت جلستك. سجّل الدخول في تبويب آخر ثم حاول مرة أخرى.", "Your session has ended. Sign in in another tab, then try again."),
  other_account: both("سُجّل الدخول بحساب آخر في هذا المتصفح. عد إلى حسابك ثم حاول مرة أخرى.", "Another account is signed in in this browser. Go back to yours, then try again."),
  unsure: both("انقطع الاتصال، ولا نعرف هل تم ذلك. حاول مرة أخرى، فلن يحدث شيء مرتين.", "The connection broke, and we do not know whether it was done. Try again: nothing happens twice."),
  failed: both("تعذّر ذلك الآن. حاول مرة أخرى.", "That did not work just now. Try again."),
};
const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const empty = (name: StoreProfile["name"]) => !name?.ar?.trim() && !name?.en?.trim();

export function Publishing({ owner, store, mayEdit, mayPublish, unsaved, revision, save, clash, bring, say }: {
  owner: string; store: string; mayEdit: boolean; mayPublish: boolean; unsaved: boolean;
  /** The draft on the server that this page works from. */
  revision: RefObject<string>;
  save: () => Promise<boolean>;
  /** Somebody else saved in between: the editor asks which version stays. */
  clash: (theirs: Draft) => void;
  bring: (page: SitePage, revision: string) => void;
  say: (note: Note) => void;
}) {
  const { lang, t } = useWords();
  const [step, setStep] = useState<Step | null>(null), [busy, setBusy] = useState(false), running = useRef(false);
  const [errors, setErrors] = useState<Errors>({}), [trouble, setTrouble] = useState("");
  const [link, setLink] = useState(""), [title, setTitle] = useState("");
  const box = useRef<HTMLDialogElement>(null), kind = step?.kind;

  useEffect(() => {
    if (!kind) return;
    if (!box.current!.open) return openQuestion(box.current!);
    // Another question in the same window: no press from before reaches it, and the keyboard starts at the safe answer.
    stepped();
    box.current!.querySelector<HTMLElement>("[data-safe]")?.focus();
  }, [kind]);

  const go = (next: Step | null, words = "") => { setErrors({}); setTrouble(words); setStep(next); if (!next) box.current?.close(); };
  /** One thing at a time. */
  async function run(work: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try { await work(); } finally { running.current = false; setBusy(false); }
  }
  /** The draft on the server is not the one of this page any more. */
  function moved(site: Site) {
    go(null);
    if (mayEdit) clash(site); else say({ text: t("حُفظت نسخة أحدث. حمّل الصفحة من جديد لتراها.", "A newer version was saved. Load the page again to see it."), bad: true });
  }

  const open = (kind: "publish" | "versions") => run(async () => {
    say(null);
    if (kind === "publish" && unsaved && !await save()) return;
    const site = await readDraft(owner, store);
    if (typeof site === "string") return say({ text: refusals[site][lang], bad: true });
    if (kind === "publish" && site.revision !== revision.current) return moved(site);
    setLink(site.store?.profile?.handle ?? "");
    setTitle(site.store?.profile?.name?.[lang] || site.store?.profile?.name?.ar || site.store?.profile?.name?.en || "");
    go({ kind, site });
  });
  /** Reads again and stays at the question, or hands over to the one about two versions. */
  async function again(words: string) {
    const site = await readDraft(owner, store);
    if (typeof site === "string") return setTrouble(refusals[site][lang]);
    if (kind === "publish" && site.revision !== revision.current) return moved(site);
    stepped();
    go({ kind: kind === "publish" ? "publish" : "versions", site }, words);
  }
  const unseen = () => again(t("تغيّرت بيانات المتجر قبل قليل. راجعها مرة أخرى.", "The store's details changed a moment ago. Look at them again."));

  const publish = (site: Site) => run(async () => {
    setTrouble("");
    const answer = await publishSite(owner, store, site.revision, site.store?.revision ?? null);
    if (answer.kind === "published") {
      go(null);
      say({ text: answer.open ? t("نُشر موقعك. يراه المتسوقون الآن.", "Your website is published. Shoppers see it now.")
        : t("نُشر موقعك، ولا يراه المتسوقون بعد لأن متجرك غير مفتوح. سيظهر لهم عندما يُفتح.", "Your website is published. Shoppers do not see it yet, because your store is not open. It shows once the store opens.") });
    } else if (answer.kind === "stale") await again("");
    else if (answer.kind === "store_unseen") await unseen();
    else if (answer.kind === "invalid") setErrors(answer.errors);
    else setTrouble(refusals[answer.why][lang]);
  });

  const details = (site: Site, asked: { link: boolean; title: boolean }) => run(async () => {
    setErrors({});
    setTrouble("");
    // Like the approval of a store: the letters say which language the name is in.
    const arabic = /[\u0600-\u06ff]/.test(title), name = { ar: arabic ? title.trim() : "", en: arabic ? "" : title.trim() };
    const answer = await saveStore(owner, store, site.store!.revision, { ...(asked.link && { handle: link.trim().toLowerCase() }), ...(asked.title && { name }) });
    if (answer === "saved") await again("");
    else if (answer === "stale") await unseen();
    else if (typeof answer === "string") setTrouble(refusals[answer][lang]);
    else setErrors(answer.errors);
  });

  const back = (site: Site, version: Version) => run(async () => {
    setTrouble("");
    const answer = await restoreVersion(owner, store, revision.current, version.revision);
    if (answer.kind === "restored") {
      bring(answer.data, answer.revision);
      go(null);
      const { left } = answer, rest = left === null ? t(" قد ينقصها منتج أو صورة لم يعد موجودًا. راجع الصفحة.", " A product or picture that no longer exists may be missing. Look over the page.")
        : left ? t(` لم يعد بعض ما فيها موجودًا، فتُركت منتجات وصور عددها ${left}.`, ` Products and pictures that no longer exist were left out: ${left}.`) : "";
      say({ text: t(`عادت نسخة ${savedWords(version.at, lang)} إلى المحرر. لا يراها المتسوقون قبل أن تنشرها.`, `The version of ${savedWords(version.at, lang)} is in the editor. Shoppers do not see it before you publish it.`) + rest });
    } else if (answer.kind === "refused") setTrouble(refusals[answer.why][lang]);
    else {
      const now = await readDraft(owner, store);
      if (typeof now === "string") setTrouble(refusals[now][lang]); else moved(now);
    }
  });

  const show = (site: Site, version: Version) => run(async () => {
    setTrouble("");
    const answer = await showVersion(owner, store, site.live!, version.revision);
    if (answer === "shown") {
      go(null);
      say({ text: site.open ? t(`يرى المتسوقون الآن نسخة ${savedWords(version.at, lang)}. ما في المحرر لم يتغير.`, `Shoppers now see the version of ${savedWords(version.at, lang)}. The editor still holds what it held.`)
        : t(`النسخة المنشورة الآن هي نسخة ${savedWords(version.at, lang)}. سيراها المتسوقون عندما يُفتح متجرك.`, `The published version is now the one of ${savedWords(version.at, lang)}. Shoppers see it once your store opens.`) });
    } else if (answer === "stale") await again(t("نشر شخص آخر نسخة أخرى قبل قليل. راجع القائمة مرة أخرى.", "Somebody else published another version a moment ago. Look at the list again."));
    else setTrouble(refusals[answer][lang]);
  });

  const no = (words: string) => <button type="button" data-safe onClick={() => go(null)}>{words}</button>;
  const notOpen = <p>{t("متجرك غير مفتوح الآن، فلن يرى المتسوقون الموقع بعد النشر مباشرة. سيظهر لهم عندما يُفتح.", "Your store is not open now, so shoppers will not see the website right after publishing. It shows once the store opens.")}</p>;

  function question(site: Site) {
    const profile = site.store?.profile ?? {};
    if (site.live === site.revision) return <><h2 id="publishing">{t("لا جديد للنشر", "Nothing new to publish")}</h2>
      <p>{t("النسخة المنشورة هي نفسها التي في المحرر.", "The published version is the one in the editor.")}</p>{!site.open && notOpen}{no(t("حسنًا", "All right"))}</>;
    const asked = { link: !!site.store && (!profile.handle || !!errors["profile.handle"]), title: !!site.store && (empty(profile.name) || !!errors["profile.name"]) };
    const other = Object.entries(errors).filter(([path]) => !(asked.link && path === "profile.handle") && !(asked.title && path.startsWith("profile.name")));
    const wrong = other.length > 0 && <ul className={css.wrong} role="alert">{other.map(([path, code]) => <li key={path}>{mistakeWords(path, code, site.data, lang)}</li>)}</ul>;
    if (asked.link || asked.title) {
      const box = (id: string, label: string, hint: string, path: string, value: string, set: (value: string) => void, ltr = false) => {
        const code = Object.entries(errors).find(([at]) => at.startsWith(path))?.[1];
        return <div className={css.field}><label className={css.label} htmlFor={id}>{label}</label>
          <input id={id} value={value} dir={ltr ? "ltr" : "auto"} maxLength={ltr ? 40 : 80} autoComplete="off" autoCapitalize="none" spellCheck={!ltr} aria-invalid={!!code || undefined} aria-describedby={id + "-hint"} onChange={event => set(event.target.value)} />
          <p id={id + "-hint"} className={code ? css.wrong : css.hint} role={code ? "alert" : undefined}>{code ? mistakeWords(path, code, null, lang) : hint}</p></div>;
      };
      return <form onSubmit={event => { event.preventDefault(); if (mayEdit) void details(site, asked); }}>
        <h2 id="publishing">{t("أكمل بيانات متجرك أولًا", "Complete your store's details first")}</h2>
        {mayEdit ? <>{asked.title && box("store-name", t("اسم المتجر", "Store name"), t("كما يراه المتسوقون.", "As shoppers see it."), "profile.name", title, setTitle)}
          {asked.link && box("store-link", t("رابط المتجر", "Store link"), t("أحرف إنجليزية صغيرة وأرقام، وشرطة بينها. لا يتغير هنا بعد النشر.", "Small English letters and digits, with a hyphen between them. It cannot be changed here after publishing."), "profile.handle", link, setLink, true)}
          {wrong}<button className={css.save} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ", "Saving") : t("احفظ وتابع", "Save and continue")}</button></>
          : <p>{t("ينقص اسم المتجر أو رابطه. اطلب من مالك المتجر أن يكملهما.", "The store's name or link is missing. Ask the store's owner to complete them.")}</p>}
        {no(t("ليس الآن", "Not now"))}</form>;
    }
    const { contact, hours, policies, description } = profile, listed = (words: unknown[]) => words.filter(Boolean).join(lang === "ar" ? "، " : ", ");
    const week = listed(days.flatMap((day, at) => {
      const periods = (hours as Record<string, { from: string; to: string }[]> | null | undefined)?.[day] ?? [];
      // 2023-01-01 was a Sunday.
      return periods.length ? `${new Date(Date.UTC(2023, 0, 1 + at)).toLocaleDateString(lang === "ar" ? "ar" : "en", { weekday: "long", timeZone: "UTC" })} ${periods.map(({ from, to }) => `\u2066${from}–${to}\u2069`).join(" ")}` : [];
    }));
    const lines: [string, string, boolean?][] = [
      [t("اسم المتجر", "Store name"), [profile.name?.ar, profile.name?.en].filter(Boolean).join(" · ")], [t("رابط المتجر", "Store link"), profile.handle ?? "", true],
      [t("الوصف", "Description"), description?.[lang] || description?.ar || description?.en || ""],
      ...Object.entries(contactWords).map(([name, words]): [string, string, boolean] => [words[lang], contact?.[name] ?? "", true]),
      [t("ساعات العمل", "Opening hours"), week], [t("السياسات", "Policies"), listed(Object.entries(policyWords).map(([name, words]) => !empty(policies?.[name]) && words[lang]))],
      [t("الصور", "Pictures"), listed([profile.logoFileId && t("الشعار", "Logo"), profile.coverFileId && t("الغلاف", "Cover")])],
    ];
    return <><h2 id="publishing">{t("هل تنشر موقعك؟", "Publish your website?")}</h2>
      {site.open ? <p>{site.live ? t("سيرى المتسوقون هذه النسخة بدل المنشورة الآن. تبقى السابقة في قائمة النسخ.", "Shoppers will see this version in place of the published one. The earlier one stays in the list of versions.")
        : t("سيرى المتسوقون موقعك بعد النشر مباشرة.", "Shoppers will see your website right after publishing.")}</p> : notOpen}
      {site.store && <><p>{t("تُنشر معه بيانات متجرك لأول مرة:", "Your store's details go out with it for the first time:")}</p>
        <dl>{lines.map(([label, value, ltr]) => value && <div key={label}><dt>{label}</dt><dd><bdi dir={ltr ? "ltr" : undefined}>{value}</bdi></dd></div>)}</dl></>}
      {wrong}<button type="button" className={css.save} aria-disabled={busy || undefined} onClick={() => void publish(site)}>{busy ? t("جارٍ النشر", "Publishing") : t("انشر الآن", "Publish now")}</button>{no(t("ليس الآن", "Not now"))}</>;
  }

  function list(site: Site) {
    return <><h2 id="publishing">{t("نسخ موقعك", "Versions of your website")}</h2>
      {site.versions.length ? <p>{t("كل نسخة نشرتها، والمسودات التي حلّ غيرها محلها.", "Every version that was published, and drafts that something else replaced.")}</p>
        : <p>{t("لا توجد نسخ بعد. تبقى هنا نسخة من كل نشر.", "No versions yet. Each time you publish, a version stays here.")}</p>}
      <ul className={css.versions}>{site.versions.map(version => {
        const live = version.revision === site.live, when = savedWords(version.at, lang);
        return <li key={version.revision}><p><bdi>{when}</bdi> <span data-live={live || undefined}>{live ? site.open ? t("يراها المتسوقون", "Shoppers see it") : t("منشورة، والمتجر غير مفتوح", "Published, store not open") : version.published ? t("نُشرت سابقًا", "Published before") : t("مسودة", "Draft")}</span></p>
          <div>{mayEdit && (version.revision !== site.revision || unsaved) && <button type="button" aria-label={t(`أعد نسخة ${when} إلى المحرر`, `Bring the version of ${when} into the editor`)} onClick={() => void back(site, version)}>{t("أعدها إلى المحرر", "Bring into the editor")}</button>}
            {mayPublish && version.published && !live && site.live && <button type="button" aria-label={t(`اعرض نسخة ${when} للمتسوقين`, `Show the version of ${when} to shoppers`)} onClick={() => go({ kind: "show", site, version })}>{t("اعرضها للمتسوقين", "Show to shoppers")}</button>}</div></li>;
      })}</ul>{no(t("إغلاق", "Close"))}</>;
  }

  return <>
    <button type="button" className={css.past} aria-label={t("نسخ موقعك", "Versions of your website")} aria-disabled={busy || undefined} onClick={() => void open("versions")}><History size={20} aria-hidden="true" /></button>
    {mayPublish && <button type="button" className={css.save} aria-disabled={busy || undefined} onClick={() => void open("publish")}>{busy && !step ? t("لحظة", "One moment") : t("نشر", "Publish")}</button>}
    <dialog ref={box} className={css.question} aria-labelledby="publishing" aria-busy={busy} onClose={() => setStep(null)}>
      {step?.kind === "publish" ? question(step.site) : step?.kind === "versions" ? list(step.site) : step && <>
        <h2 id="publishing">{t("هل تعرض هذه النسخة للمتسوقين؟", "Show this version to shoppers?")}</h2>
        <p>{t("نسخة", "The version of")} <bdi>{savedWords(step.version.at, lang)}</bdi>. {step.site.open ? t("تحل محل المنشورة الآن فورًا.", "It replaces the published one at once.") : t("تصير هي المنشورة، ويراها المتسوقون عندما يُفتح متجرك.", "It becomes the published one, and shoppers see it once your store opens.")} {t("ما في المحرر لا يتغير.", "What is in the editor does not change.")}</p>
        <button type="button" className={css.save} aria-disabled={busy || undefined} onClick={() => void show(step.site, step.version)}>{busy ? t("لحظة", "One moment") : t("اعرضها الآن", "Show it now")}</button>
        <button type="button" data-safe onClick={() => go({ kind: "versions", site: step.site })}>{t("رجوع إلى القائمة", "Back to the list")}</button></>}
      {trouble && step && <p className={css.wrong} role="alert">{trouble}</p>}
    </dialog>
  </>;
}
