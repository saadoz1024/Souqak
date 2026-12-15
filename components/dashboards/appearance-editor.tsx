"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  Palette,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import {
  appearanceHref,
  direction,
  includes,
  sectionNames,
  shopHref,
  themes,
  type AppearanceCommand,
  type AppearanceState,
  type Layout,
  type Store,
  type Storefront,
} from "../../lib/appearance";
import { searchProducts, type Locale, type Text } from "../../lib/catalog";
import { Choice } from "../choice";
import GlassFolder from "../ui/glass-folder-cards";
import MacbookMockup from "../ui/macbook-05";
import PhoneMockup from "../ui/phone-mockups-1";
import {
  AppearanceHeader,
  notes,
  PreviewModes,
  ShopView,
} from "./appearance-view";
import styles from "./appearance.module.css";

const copy = {
  ar: {
    intro: "عدّل واجهة المتجر وراجعها قبل نشر المسودة المحفوظة.",
    limits:
      "التغييرات تخص جلسة هذا المتصفح وتزول عند انتهائها أو عند إعادة تشغيل المعاينة.",
    setup: "إعدادات المتجر",
    store: "المتجر",
    theme: "القالب",
    headings: "عنوان الترحيب",
    arabic: "العنوان بالعربية",
    english: "العنوان بالإنجليزية",
    headingHelp: "أضف عنوانًا بكل لغة، حتى ٨٠ حرفًا. استخدم نصًا فقط.",
    sections: "ترتيب الأقسام",
    catalog: "اختيار المنتجات",
    searchProducts: "ابحث في المنتجات",
    noMatches: "لا توجد منتجات مطابقة.",
    selected: "مختارة",
    up: "تقديم",
    down: "تأخير",
    show: "عرض",
    preview: "معاينة المسودة",
    publish: "نشر المسودة المحفوظة",
    view: "عرض المتجر المنشور",
    save: "حفظ المسودة",
    reset: "التراجع عن التعديلات",
    restore: "استعادة النسخة السابقة",
    published: "النسخة المنشورة",
    previous: "النسخة السابقة",
    draftMatches: "المسودة مطابقة للنسخة المنشورة.",
    draftSaved: "هناك مسودة محفوظة تنتظر النشر.",
    draftNew: "احفظ التعديلات قبل النشر.",
    noPublish: "لديك صلاحية حفظ المسودة فقط في هذا المتجر.",
    saved: "حُفظت المسودة.",
    sent: "نُشرت المسودة.",
    restored: "استُعيدت النسخة السابقة.",
    loading: "جارٍ تجهيز المحرّر…",
    pending: "جارٍ تحديث المتجر…",
    denied: "انتهت الجلسة أو تغيّرت صلاحيتك. افتح لوحة التاجر من جديد.",
    conflict:
      "تغيّرت النسخة في تبويب آخر. انسخ تعديلاتك وأعد فتح المحرّر قبل المحاولة مجددًا.",
    invalid: "راجع العنوانين واستخدم نصًا فقط دون أقواس زاوية.",
    failed: "تعذّر تحديث المتجر. تعديلاتك ما زالت هنا. حاول مجددًا.",
    guest: "افتح لوحة التاجر لبدء جلسة تجريبية.",
  },
  en: {
    intro:
      "Edit the storefront and preview it before publishing the saved draft.",
    limits:
      "Changes belong to this browser session and expire when the session ends or the preview restarts.",
    setup: "Store settings",
    store: "Store",
    theme: "Theme",
    headings: "Welcome heading",
    arabic: "Arabic heading",
    english: "English heading",
    headingHelp:
      "Enter a plain-text heading in both languages, up to 80 characters each.",
    sections: "Section order",
    catalog: "Product selection",
    searchProducts: "Search products",
    noMatches: "No matching products.",
    selected: "selected",
    up: "Move",
    down: "Move",
    show: "Show",
    preview: "Draft preview",
    publish: "Publish saved draft",
    view: "View published store",
    save: "Save draft",
    reset: "Discard unsaved edits",
    restore: "Restore previous version",
    published: "Published version",
    previous: "Previous version",
    draftMatches: "The draft matches the published version.",
    draftSaved: "A saved draft is ready to publish.",
    draftNew: "Save your edits before publishing.",
    noPublish: "You can save drafts for this store.",
    saved: "Draft saved.",
    sent: "Draft published.",
    restored: "Previous version restored.",
    loading: "Preparing the editor…",
    pending: "Updating the store…",
    denied:
      "The session expired or your permission changed. Open Vendor home again.",
    conflict:
      "The store changed in another tab. Copy your edits and reopen the editor before trying again.",
    invalid: "Check both headings and use plain text without angle brackets.",
    failed:
      "The store could not be updated. Your edits are still here. Try again.",
    guest: "Open Vendor home to start a demo session.",
  },
};

const themeNames = {
  signature: { ar: "بنفسجي سوقك", en: "Souqak purple" },
  linen: { ar: "كتّان", en: "Linen" },
  grove: { ar: "زيتوني", en: "Olive" },
};
const themeSwatches = new Map([
  ["signature", "#55367a"],
  ["linen", "#70452e"],
  ["grove", "#3b5a43"],
]);

type Initial = {
  state: AppearanceState;
  instance: string;
  shop: Storefront;
  stores: { id: Store; name: Text }[];
};

export function AppearanceDenied({
  lang,
  store,
}: {
  lang: Locale;
  store: Store;
}) {
  return (
    <>
      <AppearanceHeader
        lang={lang}
        back="/vendor/home"
        switchHref={appearanceHref(store, lang === "ar" ? "en" : "ar")}
      />
      <main
        id="appearance-main"
        className={styles.page}
        lang={lang}
        dir={direction(lang)}
        tabIndex={-1}
      >
        <h1>{notes[lang].editor}</h1>
        <p role="status">{copy[lang].guest}</p>
      </main>
    </>
  );
}

export function AppearanceEditor({
  initial,
  initialLang,
}: {
  initial: Initial;
  initialLang: Locale;
}) {
  const [lang, setLang] = useState(initialLang);
  const [state, setState] = useState(initial.state);
  const [draft, setDraft] = useState(initial.state.draft);
  const [mode, setMode] = useState<"phone" | "desktop">("desktop");
  const [productQuery, setProductQuery] = useState("");
  const [notice, setNotice] = useState<keyof typeof copy.en>();
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const inFlight = useRef(false);
  const { shop, stores, instance } = initial;
  const ar = lang === "ar";
  const t = copy[lang];
  const next = ar ? "en" : "ar";
  const number = new Intl.NumberFormat(lang);
  const products = searchProducts(shop.products, { q: productQuery });
  const PreviewFrame = mode === "phone" ? PhoneMockup : MacbookMockup;
  const unsaved = JSON.stringify(draft) !== JSON.stringify(state.draft);
  const ready = JSON.stringify(state.draft) !== JSON.stringify(state.published);
  const valid = Object.values(draft.heading).every(
    (value) => value.trim() && !/[<>\p{Cc}\p{Bidi_Control}]/u.test(value),
  );
  const blocked = notice === "denied" || notice === "conflict";

  function change(patch: Partial<Layout>) {
    setDraft((current) => ({ ...current, ...patch }));
    if (!blocked) setNotice(undefined);
  }

  function move(index: number, step: number) {
    const next = index + step;
    if (next < 0 || next >= draft.sections.length) return;
    const order = [...draft.sections];
    [order[index], order[next]] = [order[next], order[index]];
    change({ sections: order });
  }

  function switchLanguage(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    window.history.replaceState(null, "", appearanceHref(shop.id, next));
    document.cookie =
      "souqak-lang=" + next + "; Path=/; SameSite=Lax; Max-Age=31536000";
    setLang(next);
  }

  async function send(action: AppearanceCommand["action"]) {
    if (inFlight.current || blocked) return;
    inFlight.current = true;
    setBusy(true);
    setNotice("pending");
    const revision = state.revision;
    const command: AppearanceCommand =
      action === "save" ? { action, revision, draft } : { action, revision };
    try {
      const response = await fetch("/api/vendor/appearance/" + shop.id, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Instance": instance,
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        setNotice(
          response.status === 403
            ? "denied"
            : response.status === 409
              ? "conflict"
              : response.status === 400
                ? "invalid"
                : "failed",
        );
        return;
      }
      const updated: AppearanceState = await response.json();
      setState(updated);
      setDraft(updated.draft);
      setNotice(
        action === "save"
          ? "saved"
          : action === "publish"
            ? "sent"
            : "restored",
      );
    } catch {
      setNotice("failed");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <AppearanceHeader
        lang={lang}
        back="/vendor/home"
        switchHref={appearanceHref(shop.id, next)}
        onSwitch={switchLanguage}
      />
      <main
        id="appearance-main"
        className={styles.page}
        lang={lang}
        dir={direction(lang)}
        tabIndex={-1}
      >
        <div className={styles.titleRow}>
          <div>
            <h1>{notes[lang].editor}</h1>
            <p>{t.intro}</p>
          </div>
          <a className={styles.control} href={shopHref(shop.id, lang)}>
            <ExternalLink size={17} aria-hidden="true" />
            {t.view}
          </a>
        </div>
        <p className={styles.scope}>{t.limits}</p>
        <div className={styles.workspace}>
          <form
            className={styles.settings}
            onSubmit={(event) => {
              event.preventDefault();
              if (unsaved && valid) void send("save");
            }}
          >
            <fieldset disabled={busy || !mounted}>
              <legend>
                <Palette size={19} aria-hidden="true" />
                {t.setup}
              </legend>
              <label>
                {t.store}
                <select
                  value={shop.id}
                  disabled={unsaved}
                  aria-describedby={unsaved ? "draft-state" : undefined}
                  onChange={(event) => {
                    const selected = stores.find(
                      (item) => item.id === event.target.value,
                    );
                    if (selected)
                      window.location.assign(appearanceHref(selected.id, lang));
                  }}
                >
                  {stores.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name[lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.theme}
                <Choice
                  aria-label={t.theme}
                  dir={direction(lang)}
                  disabled={busy || !mounted}
                  value={draft.theme}
                  swatches={themeSwatches}
                  onChange={(event) => {
                    const { value } = event.target;
                    if (includes(themes, value)) change({ theme: value });
                  }}
                >
                  {themes.map((theme) => (
                    <option key={theme} value={theme}>
                      {themeNames[theme][lang]}
                    </option>
                  ))}
                </Choice>
              </label>
            </fieldset>
            <fieldset disabled={busy || !mounted}>
              <legend>{t.headings}</legend>
              <p id="heading-help">{t.headingHelp}</p>
              {(["ar", "en"] as const).map((language) => (
                <label key={language}>
                  {language === "ar" ? t.arabic : t.english}
                  <input
                    value={draft.heading[language]}
                    maxLength={80}
                    required
                    lang={language}
                    dir={direction(language)}
                    aria-describedby="heading-help"
                    onChange={(event) =>
                      change({
                        heading: {
                          ...draft.heading,
                          [language]: event.target.value,
                        },
                      })
                    }
                  />
                </label>
              ))}
              {!valid && <p className={styles.error}>{t.invalid}</p>}
            </fieldset>
            <fieldset disabled={busy || !mounted}>
              <legend>{t.sections}</legend>
              <ol className={styles.sectionList}>
                {draft.sections.map(({ id, visible }, index) => {
                  const name = sectionNames[id][lang];
                  return (
                    <li key={id} data-visible={visible}>
                      <label className={styles.check}>
                        <input
                          type="checkbox"
                          checked={visible}
                          aria-label={t.show + " " + name}
                          onChange={(event) =>
                            change({
                              sections: draft.sections.map((section) =>
                                section.id === id
                                  ? {
                                      ...section,
                                      visible: event.target.checked,
                                    }
                                  : section,
                              ),
                            })
                          }
                        />
                        <span>{name}</span>
                      </label>
                      <button
                        className={styles.icon}
                        type="button"
                        aria-disabled={index === 0}
                        aria-label={
                          ar ? t.up + " " + name : "Move " + name + " up"
                        }
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp size={17} aria-hidden="true" />
                      </button>
                      <button
                        className={styles.icon}
                        type="button"
                        aria-disabled={index === draft.sections.length - 1}
                        aria-label={
                          ar ? t.down + " " + name : "Move " + name + " down"
                        }
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown size={17} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </fieldset>
            <fieldset disabled={busy || !mounted}>
              <legend>{t.catalog}</legend>
              <GlassFolder className={styles.productFolder}>
                <p className={styles.productCount} data-testid="appearance-product-count" aria-live="polite">
                  {number.format(draft.products.length)} {ar ? "من" : "of"}{" "}
                  {number.format(shop.products.length)} {t.selected}
                </p>
                <label className={styles.productSearch}>
                  {t.searchProducts}
                  <span>
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      value={productQuery}
                      onChange={(event) => setProductQuery(event.target.value)}
                    />
                  </span>
                </label>
                <div className={styles.productOptions}>
                  {products.map((product) => (
                    <label className={styles.check} key={product.slug}>
                      <input
                        type="checkbox"
                        checked={draft.products.includes(product.slug)}
                        onChange={(event) =>
                          change({
                            products: event.target.checked
                              ? [...draft.products, product.slug]
                              : draft.products.filter((slug) => slug !== product.slug),
                          })
                        }
                      />
                      <img src={product.image} alt="" width={32} height={32} loading="lazy" />
                      <bdi>{product.name[lang]}</bdi>
                    </label>
                  ))}
                  {!products.length && <p>{t.noMatches}</p>}
                </div>
              </GlassFolder>
            </fieldset>
            <div className={styles.actions}>
              <p id="draft-state">
                {unsaved ? t.draftNew : ready ? t.draftSaved : t.draftMatches}
              </p>
              <p className={styles.revision}>
                {t.published} {number.format(state.publishedVersion)}
                {state.previousVersion !== null && (
                  <>
                    {" "}
                    · {t.previous} {number.format(state.previousVersion)}
                  </>
                )}
              </p>
              {!state.canPublish && <p>{t.noPublish}</p>}
              <div>
                <button
                  type="submit"
                  className={styles.control}
                  disabled={!mounted || !unsaved || !valid || busy || blocked}
                >
                  <Save size={17} aria-hidden="true" />
                  {t.save}
                </button>
                {unsaved && (
                  <button
                    type="button"
                    className={styles.control}
                    disabled={busy}
                    onClick={() => {
                      setDraft(state.draft);
                      if (!blocked) setNotice(undefined);
                    }}
                  >
                    {t.reset}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.primary}
                  disabled={
                    !mounted ||
                    !state.canPublish ||
                    unsaved ||
                    !ready ||
                    busy ||
                    blocked
                  }
                  onClick={() => void send("publish")}
                >
                  {t.publish}
                </button>
                <button
                  type="button"
                  className={styles.control}
                  disabled={
                    !mounted ||
                    !state.canPublish ||
                    unsaved ||
                    state.previousVersion === null ||
                    busy ||
                    blocked
                  }
                  onClick={() => void send("restore")}
                >
                  <RotateCcw size={17} aria-hidden="true" />
                  {t.restore}
                </button>
              </div>
              <p
                role="status"
                className={
                  blocked || notice === "failed" || notice === "invalid"
                    ? styles.error
                    : styles.notice
                }
              >
                {mounted ? notice && t[notice] : t.loading}
              </p>
            </div>
          </form>
          <section className={styles.preview}>
            <div className={styles.previewBar}>
              <h2>
                <Eye size={19} aria-hidden="true" />
                {t.preview}
              </h2>
              <PreviewModes
                lang={lang}
                mode={mode}
                onChange={setMode}
                disabled={!mounted}
              />
            </div>
            <div className={styles.canvas}>
              <PreviewFrame>
                <div
                  className={styles.viewport}
                  data-testid="appearance-preview"
                  data-mode={mode}
                  role="region"
                  aria-label={t.preview}
                  tabIndex={0}
                >
                  <ShopView shop={shop} layout={draft} lang={lang} preview />
                </div>
              </PreviewFrame>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
