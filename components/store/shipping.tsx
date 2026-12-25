"use client";
// The shipping settings of a store, V043: its conditions, its days, its zones and the way to its companies.
import { Plus, SquarePen, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  carrierName, companiesPage, countryName, daysWords, deleteZone, failureWords, fieldWords, readRules, readZone, rulesText, saveRules, saveZone,
  shippingPage, sortZones, statusWords, without, zoneName, zoneText, type Carrier, type Errors, type Rules, type RulesText, type Zone,
} from "../../lib/shipping";
import { money } from "../../lib/supplier-orders";
import { CityField } from "./city-field";
import { MenuIcon } from "./dashboard-icons";
import { openQuestion } from "./question";
import { ShippingHead } from "./shipping-frame";
import { say, SwitchRow, Trouble, UnitField, useWindow, WindowHead } from "./shipping-parts";
import start from "./vendor-start.module.css";
import css from "./shipping.module.css";

/** So many zones stand in the card, as drawn. The rest comes with the button below them. */
const shownZones = 5;

export function Shipping({ lang, account, store, write, rules, zones, companies }: {
  lang: Locale; account: string; store: string;
  /** Whether this person may change something here. */
  write: boolean;
  /** Null until the store saves its conditions for the first time. */
  rules: Rules | null;
  zones: Zone[];
  companies: Pick<Carrier, "id" | "nameAr" | "nameEn" | "status">[];
}) {
  const t = say(lang), page = shippingPage(store);
  const form = useRef<HTMLFormElement>(null), working = useRef(false);
  const [saved, setSaved] = useState(rules), [text, setText] = useState(() => rulesText(rules));
  const [errors, setErrors] = useState<Errors>({}), [trouble, setTrouble] = useState<string | null>(null);
  const [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(zones), [all, setAll] = useState(false);
  const [editing, setEditing] = useState<Zone | "new" | null>(null), [zoneSaid, setZoneSaid] = useState("");

  const before = rulesText(saved), dirty = Object.entries(before).some(([name, value]) => text[name as keyof RulesText] !== value);
  useEffect(() => {
    if (!dirty) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [dirty]);
  useEffect(() => { if (Object.keys(errors).length) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [errors]);

  const set = (name: keyof RulesText) => (value: string) => { setText(now => ({ ...now, [name]: value })); setSaid(""); };
  const show = (next: Rules | null) => { setSaved(next); setText(rulesText(next)); };
  async function save() {
    if (working.current) return;
    setSaid("");
    setTrouble(null);
    const found = readRules(text, saved);
    if ("errors" in found) return setErrors(found.errors);
    setErrors({});
    // A button that does nothing and says nothing looks as if it had saved.
    if (!dirty) return setSaid(t("لا توجد تغييرات لحفظها.", "There is nothing new to save."));
    working.current = true;
    setBusy(true);
    const answer = await saveRules(account, store, saved, found.value);
    working.current = false;
    setBusy(false);
    if (answer.ok) { show(answer.rules); return setSaid(t("حُفظت إعدادات الشحن.", "The shipping settings are saved.")); }
    if (answer.latest !== undefined) show(answer.latest);
    setErrors(answer.fields);
    setTrouble(answer.code);
  }

  const wrong = (field: keyof Rules) => fieldWords(field, errors[field], lang);
  const days = readRules({ ...rulesText(null), daysFrom: text.daysFrom, daysTo: text.daysTo }, null);
  const sorted = sortZones(rows, lang), name = (zone: Zone) => zoneName(zone, lang);
  return <>
    <div className={css.page}>
      <ShippingHead lang={lang} page="settings" store={store} text={t("أين توصّل، وبكم، وخلال كم يوم.", "Where you deliver, for how much, and in how many days.")} />
      {!write && <p className={css.only}>{t("يمكنك الاطلاع فقط. يغيّر الشحن من لديه إذن من مالك المتجر.", "You can only look at this. Changing it needs permission from the owner of the store.")}</p>}
      <div className={css.grid}>
        <form ref={form} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
          <div className={css.pair}>
            <section className={css.card} aria-labelledby="conditions">
              <div className={css.cardHead}><h2 id="conditions">{t("شروط الشحن", "Shipping conditions")}</h2><p>{t("تُطبّق على جميع مناطق الشحن", "They apply to all shipping zones")}</p></div>
              <div className={css.cardBody}>
                <UnitField id="free-from" label={t("الحد الأدنى للشحن المجاني (اختياري)", "Minimum for free shipping (optional)")} unit={t("ر.س", "SAR")} value={text.freeFrom} change={set("freeFrom")} write={write} error={wrong("freeFromMinor")}
                  note={t("الشحن مجاني للطلبات بهذا المبلغ أو أكثر.", "Shipping is free for orders of this amount or more.")} />
                <UnitField id="weight" label={t("الحد الأقصى للوزن (اختياري)", "Maximum weight (optional)")} unit={t("كجم", "kg")} value={text.kilos} change={set("kilos")} write={write} error={wrong("maxGrams")}
                  note={t("لا يمكن شحن طلب أثقل. المنتج الذي لم تكتب وزنه لا يُحسب.", "A heavier order cannot be shipped. A product without a weight does not count.")} />
              </div>
            </section>
            <section className={css.card} aria-labelledby="days">
              <div className={css.cardHead}><h2 id="days">{t("مدة التوصيل المتوقعة", "Expected delivery time")}</h2><p>{t("المدة التي يستغرقها وصول الطلب للعميل", "How long an order takes to reach the customer")}</p></div>
              <div className={css.cardBody}>
                <div className={css.time}>
                  <Timer size={28} strokeWidth={1.4} aria-hidden="true" />
                  <strong>{"value" in days && days.value.daysFrom !== null ? daysWords(days.value.daysFrom, days.value.daysTo!, lang) : t("غير محددة", "Not set")}</strong>
                  <span>{t("من يوم الطلب", "From the day of the order")}</span>
                </div>
                <div className={css.two}>
                  <UnitField id="days-from" label={t("من", "From")} unit={t("يوم", "days")} mode="numeric" value={text.daysFrom} change={set("daysFrom")} write={write} error={wrong("daysFrom")} />
                  <UnitField id="days-to" label={t("إلى", "To")} unit={t("يوم", "days")} mode="numeric" value={text.daysTo} change={set("daysTo")} write={write} error={wrong("daysTo")} />
                </div>
                <p className={css.note}>{t("المدة تقديرية. إذا تركتها فارغة، تُستخدم مدة سوقك المعتادة.", "This is an estimate. If you leave it empty, Souqak's usual time is used.")}</p>
              </div>
            </section>
          </div>
          {write && (
            <div className={css.actions}>
              <div>
                <Trouble lang={lang} code={trouble} page={page} />
                <p className={css.said} role="status">{said}</p>
              </div>
              <button type="button" className={`${start.button} ${start.edge}`} disabled={!dirty || busy} onClick={() => { setText(before); setErrors({}); setTrouble(null); setSaid(""); }}>{t("إلغاء", "Cancel")}</button>
              <button type="submit" className={`${start.button} ${start.main}`} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ إعدادات الشحن", "Save shipping settings")}</button>
            </div>
          )}
        </form>

        <section className={css.card + " " + css.zones} aria-labelledby="zones">
          <div className={css.cardHead}>
            <div><h2 id="zones">{t("مناطق الشحن", "Shipping zones")}</h2><p>{t("المدن التي توصّل إليها وأسعارها", "Where you deliver, and the prices")}</p></div>
            {write && <button type="button" className={css.outline} aria-haspopup="dialog" onClick={() => { setZoneSaid(""); setEditing("new"); }}><Plus size={18} aria-hidden="true" />{t("منطقة جديدة", "New zone")}</button>}
          </div>
          <div className={css.cardBody}>
            {!rows.some(({ active }) => active) && <p className={css.care}><MenuIcon name="info" /><span>{t("يحتاج متجرك إلى منطقة نشطة واحدة على الأقل قبل افتتاحه.", "Your store needs at least one active zone before it opens.")}</span></p>}
            {rows.length > 0 && <ul className={css.list} id="zone-list">
              {(all ? sorted : sorted.slice(0, shownZones)).map(zone => (
                <li key={zone.id}>
                  <div className={css.name}><b>{name(zone)}</b><span>{lang === "ar" && zone.country === "SA" ? "السعودية" : countryName(zone.country, lang)}</span></div>
                  <bdi>{zone.priceMinor ? money(zone.priceMinor, lang) : t("مجاني", "Free")}</bdi>
                  <span className={zone.active ? css.badge : css.badge + " " + css.inactive}>{zone.active ? t("نشطة", "Active") : t("غير نشطة", "Inactive")}</span>
                  {write && <button type="button" className={css.icon} aria-haspopup="dialog" aria-label={t("تعديل المنطقة: ", "Edit the zone: ") + name(zone)} onClick={() => { setZoneSaid(""); setEditing(zone); }}><SquarePen size={18} strokeWidth={1.5} aria-hidden="true" /></button>}
                </li>
              ))}
            </ul>}
            {rows.length > shownZones && <button type="button" className={css.wide} aria-expanded={all} aria-controls="zone-list" onClick={() => setAll(!all)}>{all ? t("عرض أقل", "Show fewer") : t(`عرض جميع المناطق (${rows.length})`, `View all zones (${rows.length})`)}</button>}
            <p className={css.said} role="status">{zoneSaid}</p>
          </div>
        </section>

        <section className={css.card + " " + css.companies} aria-labelledby="companies">
          <div className={css.cardHead}><div><h2 id="companies">{t("شركات الشحن", "Shipping companies")}</h2><p>{t("الشركات التي تسلّمها طلباتك", "The companies that carry your orders")}</p></div>
            <a className={css.outline} href={companiesPage(store)}>{t("إدارة الشركات", "Manage companies")}</a></div>
          <div className={css.cardBody}>
            {companies.length ? <ul className={css.list}>{companies.map(one => (
              <li key={one.id}><div className={css.name}><b>{carrierName(one, lang)}</b></div><span className={css.badge + (one.status === "active" ? "" : " " + css[one.status])}>{statusWords(one.status, lang)}</span></li>
            ))}</ul> : <p className={css.empty}>{t("لم تضف شركة شحن بعد.", "You have not added a shipping company yet.")}</p>}
          </div>
        </section>
      </div>
    </div>
    {editing && <ZoneWindow key={editing === "new" ? "new" : editing.id} lang={lang} account={account} store={store} page={page} first={editing === "new" ? null : editing} zones={rows}
      refresh={setRows} close={() => setEditing(null)} done={(next, words) => { setRows(next); setZoneSaid(words); setEditing(null); }} />}
  </>;
}

/** One zone, new or old. It is saved by itself, apart from the conditions on the page. */
function ZoneWindow({ lang, account, store, page, first, zones, refresh, close, done }: {
  lang: Locale; account: string; store: string; page: string; first: Zone | null; zones: Zone[];
  refresh: (zones: Zone[]) => void; close: () => void; done: (zones: Zone[], words: string) => void;
}) {
  const t = say(lang);
  const box = useWindow(), question = useRef<HTMLDialogElement>(null), working = useRef(false);
  const [key] = useState(() => crypto.randomUUID());
  const [zone, setZone] = useState(first), [text, setText] = useState(() => zoneText(first));
  const [errors, setErrors] = useState<Errors>({}), [trouble, setTrouble] = useState<string | null>(null), [busy, setBusy] = useState<"save" | "delete" | null>(null);
  useEffect(() => { if (Object.keys(errors).length) box.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [errors]);

  async function run(what: "save" | "delete") {
    if (working.current) return;
    setTrouble(null);
    const found = readZone(text, zone, zones);
    if (what === "save" && "errors" in found) return setErrors(found.errors);
    setErrors({});
    working.current = true;
    setBusy(what);
    const answer = what === "save" && "value" in found ? await saveZone(account, store, zones, zone, key, found.value) : await deleteZone(account, store, zones, zone!);
    if (answer.ok) return done(answer.rows, answer.row ? t(`حُفظت المنطقة: ${zoneName(answer.row, lang)}`, `The zone is saved: ${zoneName(answer.row, lang)}`) : t(`حُذفت المنطقة: ${zoneName(zone!, lang)}`, `The zone is deleted: ${zoneName(zone!, lang)}`));
    if (answer.rows) {
      const now = answer.rows.find(({ id }) => id === zone?.id) ?? null;
      if (answer.code === "missing") return done(answer.rows, failureWords(answer, lang));
      refresh(answer.rows);
      if (now && answer.code === "stale") { setZone(now); setText(zoneText(now)); }
    }
    working.current = false;
    setBusy(null);
    setErrors(answer.fields);
    setTrouble(answer.code);
  }

  const city = fieldWords("city", errors.city, lang), after = zone && without(zone, zones);
  return <>
    <dialog ref={box} className={css.window} aria-labelledby="zone-title" onClose={close}>
      <WindowHead lang={lang} id="zone-title" close={close}>{zone ? t("تعديل المنطقة: ", "Edit the zone: ") + zoneName(zone, lang) : t("منطقة جديدة", "New zone")}</WindowHead>
      <form noValidate onSubmit={event => { event.preventDefault(); void run("save"); }}>
        <div className={css.fields}>
          <fieldset className={css.group} aria-describedby={text.rest && city ? "rest-error" : undefined}>
            <legend>{t("أين توصّل؟", "Where do you deliver?")}</legend>
            <div className={css.choices}>
              {([false, true] as const).map(rest => (
                <label className={css.choice} key={String(rest)}>
                  <input type="radio" name="place" checked={text.rest === rest} aria-invalid={rest && text.rest && city ? true : undefined} onChange={() => { setText(now => ({ ...now, rest })); setErrors({}); }} />
                  <span>{rest ? t("بقية المدن", "All other cities") : t("مدينة واحدة", "One city")}</span>
                </label>
              ))}
            </div>
            {text.rest && (city ? <p className={css.error} id="rest-error">{city}</p>
              : <p className={css.note}>{t(`كل مدينة في ${countryName(zone?.country ?? "SA", lang)} ليست لها منطقة خاصة.`, `Every city in ${countryName(zone?.country ?? "SA", lang)} that has no zone of its own.`)}</p>)}
          </fieldset>
          {!text.rest && <CityField lang={lang} id="zone-city" label={t("المدينة", "City")} value={text.city} error={city} autoComplete="off" onChange={next => setText(now => ({ ...now, city: next }))} />}
          <UnitField id="zone-price" label={t("سعر التوصيل", "Delivery price")} unit={t("ر.س", "SAR")} value={text.price} change={price => setText(now => ({ ...now, price }))}
            error={fieldWords("priceMinor", errors.priceMinor, lang)} note={t("اكتب 0 إذا كان التوصيل مجانيًا.", "Write 0 if delivery is free.")} />
          <SwitchRow title={t("منطقة نشطة", "Active zone")} text={t("يطلب المتسوقون فيها من متجرك.", "Shoppers there can order from your store.")} on={text.active} change={active => setText(now => ({ ...now, active }))} />
        </div>
        <Trouble lang={lang} code={trouble} page={page} />
        <div className={css.windowEnd}>
          <button type="submit" className={`${start.button} ${start.main}`} aria-disabled={!!busy || undefined}>{busy === "save" ? t("جارٍ الحفظ…", "Saving…") : t("حفظ المنطقة", "Save the zone")}</button>
          <button type="button" className={`${start.button} ${start.edge}`} onClick={close}>{t("إلغاء", "Cancel")}</button>
          {zone && <button type="button" className={css.delete} aria-haspopup="dialog" aria-disabled={!!busy || undefined} onClick={() => { if (!working.current) openQuestion(question.current!); }}>{busy === "delete" ? t("جارٍ الحذف…", "Deleting…") : t("حذف المنطقة", "Delete the zone")}</button>}
        </div>
      </form>
    </dialog>
    {zone && after && <dialog ref={question} className={start.ask} aria-labelledby="delete-title" aria-describedby="delete-text">
      <h2 id="delete-title">{t(`حذف منطقة ${zoneName(zone, lang)}؟`, `Delete the zone ${zoneName(zone, lang)}?`)}</h2>
      <p id="delete-text">{after.kind === "rest" ? t(`يصبح سعر التوصيل إليها سعر بقية المدن: ${money(after.priceMinor, lang)}.`, `Delivery there will cost the price of all other cities: ${money(after.priceMinor, lang)}.`)
        : after.kind === "none" ? t("لن يستطيع المتسوقون فيها الطلب من متجرك.", "Shoppers there will not be able to order from your store.")
          : after.kind === "last" ? t("هذه آخر منطقة نشطة. يحتاج متجرك إلى منطقة نشطة واحدة على الأقل.", "This is your last active zone. Your store needs at least one.")
            : t("المنطقة غير نشطة، فلا يتغيّر شيء للمتسوقين.", "The zone is not active, so nothing changes for shoppers.")}</p>
      <button type="button" className={`${start.button} ${css.danger} ${start.wide}`} onClick={() => { question.current!.close(); void run("delete"); }}>{t("نعم، احذف المنطقة", "Yes, delete the zone")}</button>
      <button type="button" className={`${start.button} ${start.quiet} ${start.wide}`} data-safe onClick={() => question.current!.close()}>{t("لا، أبقها", "No, keep it")}</button>
    </dialog>}
  </>;
}
