"use client";
import { BadgeCheck, FileUp, ImageOff, ImagePlus, Info, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { deleteDraft, pictureError, refusalWords, uploadPicture, type Picture, type PictureBox, type PictureLimits } from "../../lib/product-form";
import { moved } from "./question";
import css from "./product-pictures.module.css";

type Upload = { key: string; file: File; percent: number; failed: string | null };
const kinds: Record<string, string> = { "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" };
/** What is wrong with the file itself. Sending the same file again would not help. */
const misfits = new Set(["wrong_type", "too_large", "too_small", "required", "broken", "too_many_pixels", "full", "too_many", "closed", "denied"]);

/** A private picture of a product, or a sign that there is none. */
export function ProductPicture({ lang, store, picture, className = "" }: { lang: Locale; store: string; picture?: Picture; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  // A new version of the same picture is worth another look: it may have been checked since.
  const version = picture && picture.id + "/" + picture.revision + "/" + picture.scan;
  const words = !picture ? lang === "ar" ? "لا صور بعد" : "No images yet" : lang === "ar" ? "لا يمكن عرض الصورة الآن" : "The image cannot be shown now";
  return (
    <span className={css.picture + " " + className}>
      {picture && broken !== version ? <img key={version} src={`/api/files/${picture.id}?as=${store}`} alt="" onError={() => setBroken(version!)} /> : <><ImageOff size={24} strokeWidth={1.5} aria-hidden="true" /><small>{words}</small></>}
    </span>
  );
}

function uploadWords(code: string, { maxBytes, minSide, mediaTypes }: PictureLimits, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (code) {
    case "wrong_type": return t(`هذا النوع غير مقبول. اختر صورة ${typesOf(mediaTypes, lang)}.`, `This type is not accepted. Choose a ${typesOf(mediaTypes, lang)} image.`);
    case "too_large": return t(`الصورة أكبر من ${sizeOf(maxBytes, lang)}. اختر صورة أصغر.`, `The image is larger than ${sizeOf(maxBytes, lang)}. Choose a smaller one.`);
    case "too_small": return t(`الصورة صغيرة. يجب أن يكون كل جانب ${minSide} بكسل على الأقل.`, `The image is too small. Each side needs at least ${minSide} pixels.`);
    case "required": case "broken": case "too_many_pixels": return t("لا يمكن قراءة هذه الصورة. احفظها من جديد أو اختر صورة أخرى.", "This image cannot be read. Save it again or choose another one.");
    case "full": case "too_many": return t("بلغت الحد الأقصى للصور. احذف صورة أولًا.", "You have reached the limit for images. Remove one first.");
    case "closed": return t("رفع الصور غير متاح الآن.", "Images cannot be uploaded now.");
    case "denied": return refusalWords("denied", lang);
    case "signed_out": return t("انتهت جلستك. سجّل الدخول في نافذة أخرى ثم حاول مرة أخرى.", "Your session has ended. Sign in in another tab, then try again.");
    case "unconfirmed": return t("انقطع الاتصال. حاول مرة أخرى، ولن تُحفظ الصورة مرتين.", "The connection broke. Try again. The image is never saved twice.");
    default: return t("تعذّر رفع الصورة الآن. حاول مرة أخرى.", "The image could not be uploaded just now. Try again.");
  }
}
const typesOf = (types: string[], lang: Locale) => types.map(type => kinds[type] ?? type).join(lang === "ar" ? " أو " : " or ");
/** 240 KB or 1.4 MB. */
function sizeOf(bytes: number, lang: Locale): string {
  const [value, ar, en] = bytes < 1024 * 1024 ? [Math.max(1, Math.round(bytes / 1024)), "كيلوبايت", "KB"] as const : [Math.round(bytes / 1024 / 1024 * 10) / 10, "ميغابايت", "MB"] as const;
  return `${value} ${lang === "ar" ? ar : en}`;
}

/** V058. A new picture is kept beside the form at once; the product takes it when it is saved. The first is the main one. */
export function ProductPictures({ lang, owner, store, box, files, kept, locked, error, change, busy, again, leave }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  box: PictureBox | "loading" | "failed";
  /** In their order. Null while they were not read. */
  files: Picture[] | null;
  /** The product's own pictures as they are stored. They are only deleted when the product is saved. */
  kept: Picture[];
  locked: boolean;
  error?: string;
  change: (next: (files: Picture[]) => Picture[]) => void;
  /** How many are on their way, here or out. */
  busy: (count: number) => void;
  /** Reads them again. */
  again: () => void;
  /** Another account is signed in now. */
  leave: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [going, setGoing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const title = useRef<HTMLHeadingElement>(null), input = useRef<HTMLInputElement>(null);
  /** One after the other, so that they stay in their order. */
  const line = useRef<Promise<void>>(Promise.resolve()), gone = useRef(new Set<string>());
  const ready = typeof box === "object" ? box : null, limits = ready?.limits, own = files ?? [];
  const coming = uploads.filter(one => !one.failed).length, room = limits ? limits.maxFiles - own.length - coming : 0;
  // A picture that is being deleted must not be saved with the product either.
  useEffect(() => { busy(coming + (going ? 1 : 0)); }, [coming, going]);

  function take(list: File[]) {
    setSaid(null);
    if (!limits) return;
    const fit = list.slice(0, Math.max(0, room));
    if (fit.length < list.length) setSaid({ bad: true, text: t(`أقصى عدد للصور ${limits.maxFiles}. لم تُضف كل الصور.`, `At most ${limits.maxFiles} images. Not all of them were added.`) });
    const added = fit.map((file): Upload => ({ key: crypto.randomUUID(), file, percent: 0, failed: file.size ? pictureError(file, limits) : "required" }));
    setUploads(now => [...now, ...added]);
    moved();
    for (const one of added) if (!one.failed) queue(one);
  }
  const queue = (one: Upload) => { line.current = line.current.then(() => send(one)); };
  const mark = (key: string, more: Partial<Upload>) => setUploads(now => now.map(one => one.key === key ? { ...one, ...more } : one));
  async function send({ key, file }: Upload) {
    if (gone.current.has(key)) return;
    const answer = await uploadPicture(owner, store, file, key, percent => mark(key, { percent }));
    // Taken out of the list while it was on its way.
    if (gone.current.has(key)) { if (answer.ok) await deleteDraft(owner, store, answer.value); return; }
    if (!answer.ok) return answer.code === "other_account" ? leave() : mark(key, { failed: answer.fields.file ?? answer.code });
    setUploads(now => now.filter(one => one.key !== key));
    change(now => now.some(({ id }) => id === answer.value.id) ? now : [...now, answer.value]);
    setSaid({ bad: false, text: t("أُضيفت الصورة ", "Image added: ") + file.name });
  }
  const retry = (one: Upload) => { mark(one.key, { failed: null, percent: 0 }); queue(one); };
  const forget = ({ key }: Upload) => { gone.current.add(key); setUploads(now => now.filter(one => one.key !== key)); after(); };
  const after = () => { moved(); title.current?.focus({ preventScroll: true }); };

  async function remove(picture: Picture) {
    if (going || locked) return;
    setSaid(null);
    // The product's own picture stays until the product is saved. The other one belongs to nothing yet.
    if (!kept.some(({ id }) => id === picture.id)) {
      setGoing(picture.id);
      const answer = await deleteDraft(owner, store, picture);
      setGoing(null);
      if (!answer.ok && answer.code === "other_account") return leave();
      if (!answer.ok && answer.code !== "missing") return setSaid({ bad: true, text: answer.code === "signed_out" ? uploadWords("signed_out", limits!, lang) : t("تعذّر حذف الصورة الآن. حاول مرة أخرى.", "The image could not be removed just now. Try again.") });
    }
    change(now => now.filter(({ id }) => id !== picture.id));
    after();
  }
  const first = (picture: Picture) => { change(now => [picture, ...now.filter(({ id }) => id !== picture.id)]); setSaid({ bad: false, text: t("أصبحت هذه الصورة هي الرئيسية.", "This is the main image now.") }); after(); };
  /** A file that is dropped beside the box would take the browser away from the form. */
  const stay = (event: React.DragEvent) => { if (!(event.target instanceof HTMLInputElement) || event.target.matches(":disabled")) event.preventDefault(); };
  const shut = !ready?.open || room <= 0;

  return (
    <section className={css.card} aria-labelledby="step-title-2" onDragOver={stay} onDrop={stay}>
      <div className={css.head}><h2 id="step-title-2" ref={title} tabIndex={-1}>{t("صور المنتج", "Product images")}</h2>
        <p>{t("أضف صورًا واضحة لمنتجك. الصورة الأولى هي الرئيسية.", "Add clear images of your product. The first one is the main image.")}</p></div>
      <div className={css.body}>
        {box === "loading" ? <p className={css.none} role="status">{t("جارٍ تحميل الصور…", "Loading the images…")}</p>
          : box === "failed" ? <div className={css.none} role="alert"><p>{t("تعذّر تحميل الصور. ما تحفظه الآن لا يغيّرها.", "The images could not be loaded. What you save now does not change them.")}</p><button type="button" className={css.link} onClick={again}>{t("حاول مرة أخرى", "Try again")}</button></div>
            : !box.open ? <p className={css.none}>{t("رفع الصور غير متاح بعد. أكمل بقية الخطوات، وأضف الصور لاحقًا.", "Images cannot be uploaded yet. Go on with the other steps, and add the images later.")}</p>
              : <label className={css.drop} data-over={over ? "" : undefined} data-shut={shut ? "" : undefined} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
                <input ref={input} type="file" multiple accept={box.limits.mediaTypes.join(",")} disabled={shut} onChange={event => { const list = [...event.target.files ?? []]; event.target.value = ""; if (list.length) take(list); }} />
                <FileUp size={24} strokeWidth={1.5} aria-hidden="true" />
                <b>{room > 0 ? t("أسقط صورك هنا، أو اضغط للتصفح", "Drop your images here, or click to browse") : t("بلغت الحد الأقصى للصور", "You have reached the limit for images")}</b>
                <small>{t(`الأبعاد: ${box.limits.minSide} × ${box.limits.minSide} بكسل على الأقل. الحجم: حتى ${sizeOf(box.limits.maxBytes, lang)}. الصيغة: ${typesOf(box.limits.mediaTypes, lang)}.`,
                  `Dimensions: at least ${box.limits.minSide} × ${box.limits.minSide} pixels. Size: up to ${sizeOf(box.limits.maxBytes, lang)}. Format: ${typesOf(box.limits.mediaTypes, lang)}.`)}</small>
                <small>{t(`الحد الأقصى ${box.limits.maxFiles} ${box.limits.maxFiles > 10 ? "صورة" : "صور"}`, `At most ${box.limits.maxFiles} images`)}</small>
              </label>}

        {own.length > 0 && <ul className={css.list} aria-label={t("صور المنتج", "Product images")}>
          {own.map((picture, n) => <li key={picture.id} data-first={n ? undefined : ""}>
            <ProductPicture lang={lang} store={store} picture={picture} className={css.thumb} />
            {n === 0 && <b className={css.badge} aria-hidden="true">1</b>}
            <button type="button" className={css.x} aria-label={t(`حذف الصورة ${n + 1}: `, `Remove image ${n + 1}: `) + picture.name} aria-disabled={going === picture.id || undefined} onClick={() => void remove(picture)}><X size={14} strokeWidth={2} aria-hidden="true" /></button>
            <span>{n === 0 ? t("الصورة الرئيسية", "Main image") : n + 1}</span>
            {picture.scan !== "clean" && <span className={css.scan} data-bad={picture.scan === "refused" ? "" : undefined}>{picture.scan === "refused" ? t("لم تجتز الفحص. احذفها.", "Did not pass the check. Remove it.") : t("قيد الفحص", "Being checked")}</span>}
            {n > 0 && <button type="button" className={css.link} aria-label={t(`اجعلها الرئيسية: الصورة ${n + 1}`, `Make main: image ${n + 1}`)} onClick={() => first(picture)}>{t("اجعلها الرئيسية", "Make main")}</button>}
          </li>)}
          {!shut && <li><button type="button" className={css.more} onClick={() => input.current?.click()}><ImagePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة صورة", "Add image")}</span></button></li>}
        </ul>}

        {uploads.length > 0 && <ul className={css.uploads} aria-label={t("صور قيد الرفع", "Images on their way")}>
          {uploads.map(one => <li key={one.key} data-bad={one.failed ? "" : undefined}>
            <span className={css.file}><bdi>{one.file.name}</bdi><small>{sizeOf(one.file.size, lang)}</small></span>
            {one.failed ? <p role="alert">{uploadWords(one.failed, limits!, lang)}</p>
              : <span className={css.bar} role="progressbar" aria-label={t("رفع ", "Uploading ") + one.file.name} aria-valuenow={one.percent} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: one.percent + "%" }} /></span>}
            {one.failed && !misfits.has(one.failed) && <button type="button" className={css.small} aria-label={t("حاول مرة أخرى: ", "Try again: ") + one.file.name} onClick={() => retry(one)}>{t("حاول مرة أخرى", "Try again")}</button>}
            <button type="button" className={css.small} aria-label={t("إزالة ", "Remove ") + one.file.name} onClick={() => forget(one)}>{t("إزالة", "Remove")}</button>
          </li>)}
        </ul>}
        <p className={said?.bad || error ? css.error : "spoken"} role={said?.bad || error ? "alert" : "status"}>{error || said?.text}</p>

        <div className={css.tips}><span className={css.round}><Info size={16} aria-hidden="true" /></span><h3>{t("للحصول على صور أفضل", "For better images")}</h3>
          <ul>{[t("الصورة الأولى هي صورة المنتج الرئيسية.", "The first image is the main one."), t("أضف صورًا من زوايا مختلفة.", "Show the product from different sides."), t("استخدم إضاءة جيدة.", "Use good light.")].map(text => <li key={text}><BadgeCheck size={16} strokeWidth={1.5} aria-hidden="true" />{text}</li>)}</ul></div>
      </div>
    </section>
  );
}
