"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { deleteDraft, readBox, saveDocuments, sendApplication, startAgain, upload, type Box, type Document, type DocumentsScreen, type Failure } from "../../lib/vendor-documents";
import { chooseAgainPage } from "../../lib/vendor-register";
import { MenuIcon } from "./dashboard-icons";
import start from "./vendor-start.module.css";
import css from "./vendor-documents.module.css";

type Say = (ar: string, en: string) => string;
const say = (lang: Locale): Say => (ar, en) => lang === "ar" ? ar : en;
const documentsPage = "/vendor/documents", home = "/vendor/start";
const signInFrom = (page: string) => window.location.assign("/sign-in?next=" + encodeURIComponent(page));

/** 32 KB, 1.5 MB, 5 GB. */
function size(bytes: number, t: Say) {
  const [amount, unit] = bytes >= 1024 ** 3 ? [bytes / 1024 ** 3, t("جيجابايت", "GB")] : bytes >= 1024 ** 2 ? [bytes / 1024 ** 2, t("ميجابايت", "MB")] : [Math.max(1, bytes / 1024), t("كيلوبايت", "KB")];
  return `${amount < 10 ? Math.round(amount * 10) / 10 : Math.round(amount)} ${unit}`;
}
const kinds: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPG", "image/png": "PNG" };

/** What is wrong with one file, and what to do. */
function fileWords({ code, fields }: Failure, limits: Box["limits"], t: Say) {
  switch (fields.file ?? code) {
    case "too_large": return t(`الملف أكبر من ${size(limits.maxBytes, t)}. اختر ملفًا أصغر.`, `The file is larger than ${size(limits.maxBytes, t)}. Choose a smaller one.`);
    case "wrong_type": return t("هذا النوع غير مقبول. اختر ملف PDF أو JPG أو PNG.", "This type is not accepted. Choose a PDF, JPG or PNG file.");
    case "required": case "broken": case "too_many_pixels": return t("لا يمكن قراءة هذا الملف. احفظه من جديد أو اختر ملفًا آخر.", "This file cannot be read. Save it again or choose another one.");
    case "full": case "too_many": return t("بلغت الحد الأقصى للملفات. احذف ملفًا أولًا.", "You have reached the limit for files. Delete one first.");
    case "closed": return t("إرسال المستندات غير متاح بعد.", "Sending documents is not available yet.");
    case "busy": return t("تُرفع ملفات كثيرة الآن. حاول بعد لحظات.", "Too many files are being uploaded right now. Try again in a moment.");
    default: return common(code, t) ?? t("لم يكتمل الرفع. حاول مرة أخرى.", "The upload did not finish. Try again.");
  }
}
/** The refusals that mean the same everywhere. */
function common(code: string, t: Say) {
  if (code === "signed_out") return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
  if (code === "other_account") return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now.");
  if (code === "denied") return t("ليست لديك صلاحية لهذا التغيير.", "You do not have the right to do this.");
  return null;
}
function changeWords({ code, fields }: Failure, t: Say) {
  if (code === "stale" || code === "closed" || code === "missing") return t("تغيّر طلبك في مكان آخر. حدّث الصفحة لترى حالته.", "Your application was changed somewhere else. Reload the page to see how it stands.");
  if (code === "uploads_closed") return t("إرسال المستندات غير متاح بعد.", "Sending documents is not available yet.");
  if (code === "unconfirmed") return t("انقطع الاتصال، وقد يكون التغيير حُفظ. حدّث الصفحة قبل المحاولة مرة أخرى.", "The connection broke, so the change may have been saved. Reload the page before you try again.");
  if (code === "invalid" && fields.documents) return t("أحد الملفات غير صالح أو لم يعد موجودًا. حدّث الصفحة وراجع ملفاتك.", "One of the files is not valid or no longer there. Reload the page and check your files.");
  if (code === "invalid" && fields.link) return t("أخذ متجر آخر رابط متجرك. تواصل معنا لتغييره.", "Another store has taken your store link. Contact us to change it.");
  if (code === "invalid") return t("بيانات تسجيلك غير مكتملة.", "Your registration details are not complete.");
  return common(code, t) ?? t("تعذّر الحفظ الآن. حاول مرة أخرى.", "This could not be saved just now. Try again.");
}
const needsReload = ({ code, fields }: Failure) => ["stale", "closed", "missing", "unconfirmed", "other_account"].includes(code) || !!fields.documents;

type Row = { key: string; file: File; state: "waits" | "sending" | "failed"; percent: number; why: string; again: boolean };

const Shell = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) =>
  <section className={start.page + " " + css.card} aria-labelledby="documents-title"><div className={css.title}><h1 id="documents-title">{title}</h1>{text && <p>{text}</p>}</div>{children}</section>;

/** The documents of the application (V008). `own`: the page it stands on for a supplier, a factory or an investor. That page is their
 * home as well, so no way back is drawn. */
export function VendorDocuments({ lang, account, application, own }: { lang: Locale; own?: string } & Omit<Extract<DocumentsScreen, { kind: "open" }>, "kind">) {
  const t = say(lang), page = own ?? documentsPage, signIn = () => signInFrom(page);
  const [box, setBox] = useState<Box | Failure | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  /** The file that was kept: its delete button gets the keyboard's place back. */
  const [spared, setSpared] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "delete" | null>(null);
  const [trouble, setTrouble] = useState<Failure | null>(null);
  const [said, setSaid] = useState("");
  const [over, setOver] = useState(false);
  const revision = useRef(application.revision);
  // A second press comes before the screen shows the first one.
  const working = useRef(false), sending = useRef(false);
  const queue = useRef<Row[]>([]);
  const picker = useRef<HTMLInputElement>(null);

  async function load() {
    setBox(null);
    const answer = await readBox(account, application.id);
    if (!answer.ok && answer.code === "signed_out") return signIn();
    setBox(answer.ok ? answer.value : answer);
  }
  useEffect(() => { void load(); }, []);

  if (!box) return <Shell title={t("رفع المستندات", "Upload documents")} text=""><p className="spoken" role="status">{t("جارٍ التحميل", "Loading")}</p>
    <div className={css.files} aria-hidden="true"><i className={start.bone} style={{ blockSize: 132 }} />{[1, 2].map(n => <i key={n} className={start.bone} style={{ blockSize: 72, marginBlockStart: 6 }} />)}</div></Shell>;
  if ("ok" in box) return <Shell title={t("تعذّر تحميل مستنداتك", "Your documents did not load")} text={common(box.code, t) ?? t("تحقق من اتصالك بالإنترنت، ثم حاول مرة أخرى.", "Check your internet connection, then try again.")}>
    <button type="button" className={`${start.button} ${start.main} ${start.wide}`} onClick={() => box.code === "other_account" ? window.location.reload() : void load()}>{t("حاول مرة أخرى", "Try again")}</button></Shell>;

  const { open, limits, kept, drafts } = box;
  const files = [...kept, ...drafts];
  const change = (key: string, now: Partial<Row>) => setRows(all => all.map(row => row.key === key ? { ...row, ...now } : row));
  const update = (work: (now: Box) => Box) => setBox(now => now && !("ok" in now) ? work(now) : now);

  /** One after the other: the server takes only so much at once from one person. */
  async function pump() {
    if (sending.current) return;
    sending.current = true;
    for (let row; (row = queue.current.shift());) {
      const { key, file } = row;
      change(key, { state: "sending", percent: 0, why: "" });
      const answer = await upload(account, file, key, percent => change(key, { percent }));
      if (answer.ok) {
        setRows(all => all.filter(one => one.key !== key));
        update(now => ({ ...now, drafts: [...now.drafts.filter(({ id }) => id !== answer.value.id), answer.value] }));
        setSaid(t(`رُفع الملف ${file.name}`, `${file.name} is uploaded`));
      } else if (answer.code === "signed_out") { sending.current = false; return signIn(); }
      else change(key, { state: "failed", why: fileWords(answer, limits, t), again: !answer.fields.file });
    }
    sending.current = false;
  }
  function add(chosen: Iterable<File>) {
    if (!open || busy) return;
    const fresh = Array.from(chosen, (file): Row => {
      // Told at once. The server looks at the content itself.
      const wrong = file.size > limits.maxBytes ? "too_large" : !file.size ? "required" : file.type && !limits.mediaTypes.includes(file.type) ? "wrong_type" : "";
      return { key: crypto.randomUUID(), file, percent: 0, again: false, state: wrong ? "failed" : "waits", why: wrong && fileWords({ ok: false, code: "invalid", fields: { file: wrong } }, limits, t) };
    });
    setRows(all => [...all, ...fresh]);
    queue.current.push(...fresh.filter(({ state }) => state === "waits"));
    void pump();
  }

  /** Runs one change at a time. */
  async function change1(kind: "send" | "delete", work: () => Promise<Failure | null>) {
    if (working.current) return;
    working.current = true;
    setBusy(kind);
    setTrouble(null);
    const refused = await work();
    if (refused?.code === "signed_out") return signIn();
    setTrouble(refused);
    setBusy(null);
    working.current = false;
  }
  const remove = (document: Document) => change1("delete", async () => {
    const draft = drafts.includes(document);
    if (draft) {
      const answer = await deleteDraft(account, document);
      if (!answer.ok && answer.code !== "missing") return answer;
    } else {
      const answer = await saveDocuments(account, application.id, revision.current, kept.filter(one => one !== document).map(({ id }) => id));
      if (!answer.ok) return answer;
      revision.current = answer.value.revision;
    }
    setAsking(null);
    update(now => ({ ...now, kept: now.kept.filter(({ id }) => id !== document.id), drafts: now.drafts.filter(({ id }) => id !== document.id) }));
    setSaid(t(`حُذف الملف ${document.name}`, `${document.name} is deleted`));
    picker.current?.focus();
    return null;
  });
  const send = () => change1("send", async () => {
    const saved = await saveDocuments(account, application.id, revision.current, files.map(({ id }) => id));
    if (!saved.ok) return saved;
    revision.current = saved.value.revision;
    update(now => ({ ...now, kept: files, drafts: [] }));
    const sent = await sendApplication(account, application.id, saved.value.revision);
    if (!sent.ok) return sent;
    window.location.assign(own ?? "/vendor/register/sent");
    // The next page says that it was sent. Until it comes the button stays busy.
    return new Promise(() => {});
  });

  const uploading = rows.some(({ state }) => state !== "failed"), refused = files.some(({ scan }) => scan === "refused");
  const why = !open ? t("إرسال المستندات غير متاح بعد. بياناتك محفوظة، وسنفتح الإرسال هنا.", "Sending documents is not available yet. Your details are saved, and sending will open on this page.")
    : uploading ? t("انتظر حتى يكتمل رفع الملفات.", "Wait until the files are uploaded.")
      : refused ? t("احذف الملف المرفوض أولًا.", "Delete the refused file first.")
        : !files.length ? t("أضف ملفًا واحدًا على الأقل.", "Add at least one file.") : "";
  const paper = (kind: string) => <span className={css.paper} aria-hidden="true"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Zm0 0v5h5" /></svg><b>{kind}</b></span>;
  const bin = <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 6.5h17M5.5 6.5l1 12A2.5 2.5 0 0 0 9 21h6a2.5 2.5 0 0 0 2.5-2.5l1-12M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M10 11v5.5m4-5.5v5.5" /></svg>;

  return (
    <Shell title={t("رفع المستندات", "Upload documents")} text={t("أضف المستندات المطلوبة لإتمام مراجعة طلبك", "Add the documents required to review your application.")}>
      {application.reason && <div className={css.reason}><MenuIcon name="info" /><p><b>{t("طلبت سوقك تصحيحًا", "Souqak asked for a correction")}</b><span dir="auto">{application.reason}</span></p></div>}
      <div className={css.files}>
        <label className={css.drop} data-over={over || undefined} data-shut={!open || !!busy || undefined}
          onDragOver={event => { event.preventDefault(); setOver(open && !busy); }} onDragLeave={() => setOver(false)}
          onDrop={event => { event.preventDefault(); setOver(false); add(event.dataTransfer.files); }}>
          <input ref={picker} type="file" multiple accept={limits.mediaTypes.join(",")} disabled={!open} aria-describedby={open ? "file-limit" : "file-limit send-why"}
            onChange={event => { add(event.currentTarget.files ?? []); event.currentTarget.value = ""; }} />
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12.5 3H17a3 3 0 0 1 3 3v9l-6 6H8a3 3 0 0 1-3-3v-5M20 15h-3a3 3 0 0 0-3 3v3M7 10V3M4 6l3-3 3 3" /></svg>
          <span className={css.dropTitle}>{open ? t("قم بإسقاط ملفاتك هنا، أو انقر للتصفح", "Drop your files here, or click to browse") : t("رفع الملفات غير متاح بعد", "Uploading files is not available yet")}</span>
          <span className={css.dropLimit} id="file-limit">{t(`PDF أو JPG أو PNG، حتى ${size(limits.maxBytes, t)} لكل ملف`, `PDF, JPG or PNG, up to ${size(limits.maxBytes, t)} each`)}{limits.maxTotalBytes && t(`، الحد الإجمالي ${size(limits.maxTotalBytes, t)}`, `, ${size(limits.maxTotalBytes, t)} in total`)}</span>
        </label>
        <ul aria-label={t("ملفاتك", "Your files")}>
          {files.map(document => <li className={css.file} key={document.id}>
            {paper(kinds[document.mediaType] ?? "")}
            <div className={css.body}><p><strong><bdi>{document.name}</bdi></strong></p>
              {asking === document.id ? <p className={css.ask}>{t("حذف هذا الملف؟ لا يمكن استرجاعه.", "Delete this file? It cannot be brought back.")}</p>
                : <p className={document.scan === "refused" ? css.wrong : css.size}>{size(document.bytes, t)}{document.scan === "waiting" && t(" · قيد الفحص", " · being checked")}{document.scan === "refused" && t(" · رُفض في فحص الفيروسات. احذفه وأرسل نسخة أخرى.", " · refused by the virus check. Delete it and send another copy.")}</p>}</div>
            {asking === document.id ? <div className={css.answers}>
              <button type="button" className={css.yes} aria-disabled={!!busy || undefined} onClick={() => void remove(document)}>{t("احذف", "Delete")}</button>
              <button type="button" autoFocus onClick={() => { if (!busy) { setSpared(document.id); setAsking(null); } }}>{t("أبقِه", "Keep")}</button></div> : <>
              {document.scan === "clean" && <a className={css.action} href={"/api/files/" + document.id} download={document.name} aria-label={t("تنزيل ", "Download ") + document.name}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 18a5 5 0 0 1-1-9.9 6 6 0 0 1 11.700 0A4.5 4.5 0 0 1 18 17M12 11v10m-3-3 3 3 3-3" /></svg></a>}
              <button type="button" className={css.action} autoFocus={spared === document.id} disabled={!!busy} aria-label={t("حذف ", "Delete ") + document.name} onClick={() => setAsking(document.id)}>{bin}</button></>}
          </li>)}
          {rows.map(({ key, file, state, percent, why, again }) => <li className={css.file} key={key}>
            {paper(kinds[file.type] ?? "")}
            <div className={css.body}><p><strong><bdi>{file.name}</bdi></strong><span className={css.size}>{size(file.size, t)}</span></p>
              {state === "failed" ? <p className={css.wrong} role="alert">{why}</p> : <div className={css.progress}>
                <span role="progressbar" aria-label={t("رفع ", "Uploading ") + file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ inlineSize: percent + "%" }} /></span><bdi dir="ltr">{percent}%</bdi></div>}</div>
            {state === "failed" && <div className={css.answers}>
              {again && <button type="button" onClick={() => { const row = rows.find(one => one.key === key)!; if (queue.current.some(one => one.key === key)) return; change(key, { state: "waits" }); queue.current.push(row); void pump(); }}>{t("حاول مرة أخرى", "Try again")}</button>}
              <button type="button" onClick={() => setRows(all => all.filter(one => one.key !== key))}>{t("إزالة", "Remove")}</button></div>}
          </li>)}
        </ul>
      </div>
      <p className="spoken" role="status">{said}</p>
      {trouble && <div className={css.trouble} role="alert"><p>{changeWords(trouble, t)}</p>{needsReload(trouble) && <button type="button" onClick={() => window.location.reload()}>{t("حدّث الصفحة", "Reload the page")}</button>}</div>}
      <div className={css.end}>
        <button type="button" className={`${start.button} ${start.main}`} disabled={!!why} aria-disabled={!!busy || undefined} aria-describedby={why ? "send-why" : undefined} onClick={() => void send()}>{busy === "send" ? t("جارٍ الإرسال…", "Sending…") : t("إرسال الطلب", "Send request")}</button>
        {!own && <a className={`${start.button} ${start.edge}`} href={home}>{t("العودة إلى الرئيسية", "Back to Home")}</a>}
      </div>
      {why && <p className={start.why} id="send-why">{why}</p>}
      {/* The first page leads a draft with all its steps here, so the way back to the choice is here too. After staff asked for more the kind stays. */}
      {!own && !application.reason && <p className={css.change}><span>{t("أنت تسجّل كتاجر.", "You are registering as a merchant.")}</span><a href={chooseAgainPage}>{t("تغيير نوع الحساب", "Change your kind of account")}</a></p>}
    </Shell>
  );
}

/** After a refusal: why, and a new application with the same details. `own` as above. */
export function ApplyAgain({ lang, account, reason, own }: { lang: Locale; account: string; reason: string | null; own?: string }) {
  const t = say(lang), page = own ?? documentsPage, signIn = () => signInFrom(page);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState<Failure | null>(null);
  const working = useRef(false);
  async function again() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setTrouble(null);
    const answer = await startAgain(account);
    if (answer.ok) return window.location.assign(page);
    if (answer.code === "signed_out") return signIn();
    setTrouble(answer);
    setBusy(false);
    working.current = false;
  }
  return (
    <Shell title={t("قدّم طلبًا جديدًا", "Apply again")} text={t("ننقل بياناتك واسم متجرك إلى الطلب الجديد. تضيف أنت المستندات من جديد.", "We copy your details and your store's name to the new application. You add the documents again.")}>
      <div className={css.reason + " " + css.refused}><MenuIcon name="info" /><p><b>{t("سبب عدم الموافقة على الطلب السابق", "Why the last application was not approved")}</b><span dir="auto">{reason ?? t("لم يُكتب سبب.", "No reason was given.")}</span></p></div>
      {trouble && <div className={css.trouble} role="alert"><p>{changeWords(trouble, t)}</p>{needsReload(trouble) && <button type="button" onClick={() => window.location.reload()}>{t("حدّث الصفحة", "Reload the page")}</button>}</div>}
      <div className={css.end}>
        <button type="button" className={`${start.button} ${start.main}`} aria-disabled={busy || undefined} onClick={() => void again()}>{busy ? t("جارٍ البدء…", "Starting…") : t("ابدأ طلبًا جديدًا", "Start a new application")}</button>
        {!own && <a className={`${start.button} ${start.edge}`} href={home}>{t("العودة إلى الرئيسية", "Back to Home")}</a>}
      </div>
    </Shell>
  );
}
