"use client";
// Which notices reach a person of a supplier, a factory or an investor, through which channels, and when they wait. The page of a store
// (V035, settings-notices.tsx) draws a fixed list of a store's kinds. Here every kind of this side is a row, with the server's name for it.
import { Bell, Clock, FileText, Handshake, Info, MessageSquare, Package, Send, ShoppingBag, Store, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { noticeCards, type NoticeTopic, type Party } from "../../lib/business-settings";
import { channels, noticeChanges, noticesFormOf, quietError, saveNotices, type Channel, type Notices } from "../../lib/settings";
import { about, Card, Field, goTo, Head, Refused, SaveBar, SwitchRow, useSaving } from "./settings";
import css from "./settings-notices.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
const topics: Record<NoticeTopic, { icon: LucideIcon; title: Words; sub: Words }> = {
  orders: { icon: ShoppingBag, title: { ar: "الطلبات", en: "Orders" }, sub: { ar: "الطلبات الجديدة والملغاة", en: "New and cancelled orders" } },
  quotes: { icon: Handshake, title: { ar: "عروض الأسعار", en: "Quotes" }, sub: { ar: "طلبات الأسعار والرد عليها", en: "Requests for a price and the answers to them" } },
  production: { icon: Wrench, title: { ar: "التصنيع", en: "Production" }, sub: { ar: "طلبات التصنيع ومراحلها", en: "Production requests and their steps" } },
  stores: { icon: Store, title: { ar: "المتاجر", en: "Stores" }, sub: { ar: "المتاجر التي تتابعها والفرص الجديدة", en: "The stores you follow and new opportunities" } },
  payments: { icon: Wallet, title: { ar: "الدفعات والأرباح", en: "Payments and earnings" }, sub: { ar: "الدفعات والتحويلات إلى حسابك", en: "Payments and transfers to your account" } },
  stock: { icon: Package, title: { ar: "المخزون", en: "Stock" }, sub: { ar: "الكميات التي توشك أن تنفد", en: "Quantities that are running low" } },
  messages: { icon: MessageSquare, title: { ar: "الرسائل", en: "Messages" }, sub: { ar: "الرسائل الجديدة", en: "New messages" } },
  reports: { icon: FileText, title: { ar: "التقارير", en: "Reports" }, sub: { ar: "التقارير التي أصبحت جاهزة", en: "Reports that are ready" } },
  others: { icon: Bell, title: { ar: "إشعارات أخرى", en: "Other alerts" }, sub: { ar: "كل ما عدا ذلك", en: "Everything else" } },
};
const channelNames: Record<typeof channels[number], Words> = {
  email: { ar: "البريد الإلكتروني", en: "Email" }, sms: { ar: "رسائل SMS", en: "SMS messages" }, push: { ar: "الإشعارات الفورية", en: "Push alerts" },
};
const own: Record<string, Words> = { stale: { ar: "غُيّرت هذه الإعدادات من نافذة أو جهاز آخر قبل حفظك، فلم يُحفظ شيء.", en: "These settings were changed in another window or on another device before you saved, so nothing was saved." } };

export function BusinessNotices({ lang, side, account, first }: { lang: Locale; side: Party; account: string; first: Notices }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first), [form, setForm] = useState(() => noticesFormOf(first)), [tried, setTried] = useState(false);
  const saving = useSaving(Object.keys(noticeChanges(stored, form)).length > 0);
  const cards = noticeCards(side, stored.kinds).map(({ topic, rows }) => ({ id: topic, rows, ...topics[topic] }));
  const bad = tried ? quietError(form) : "", missing = t("اختر الوقت.", "Choose the time.");
  const fromError = bad === "from" ? missing : undefined, toError = bad === "to" ? missing : bad === "same" ? t("اختر وقتًا غير وقت البداية.", "Choose a time other than the start.") : undefined;
  const choose = (kind: string, name: Channel, on: boolean) => setForm({ ...form, choices: { ...form.choices, [kind]: { ...form.choices[kind]!, [name]: on } } });
  const name = ({ titleAr, titleEn }: { titleAr: string; titleEn: string }) => t(titleAr, titleEn);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    setTried(true);
    const mistake = quietError(form);
    if (mistake) { saving.say("invalid"); return goTo(mistake === "from" ? "quiet-from" : "quiet-to"); }
    const answer = await saving.run(() => saveNotices(account, stored, form));
    // What was changed while this was being saved stays as it is.
    if (answer?.ok) { setStored(answer.value); setForm(now => now === form ? noticesFormOf(answer.value) : now); }
  }

  return (
    <form className={shared.page} onSubmit={save} noValidate>
      <Head title={t("الإشعارات", "Notifications")} sub={t("اختر التنبيهات التي تصلك من سوقك. اختياراتك لك وحدك، وهي نفسها في كل أعمالك.", "Choose the alerts you receive from Souqak. Your choices are yours alone, and the same in all your businesses.")} />
      <div className={css.grid}>
        {cards.map(({ id, icon, title, sub, rows }) => (
          <Card key={id} id={"about-" + id} icon={icon} title={title[lang]} sub={sub[lang]}>
            <div className={css.rows}>
              {rows.map(row => <SwitchRow key={row.kind} id={row.kind} on={form.choices[row.kind]!.on} off={row.fixed.includes("on")} change={on => choose(row.kind, "on", on)}
                label={<>{name(row)}{row.important && <> <span className={css.badge}>{t("مهم", "Important")}</span></>}</>} />)}
            </div>
            {rows.some(({ fixed }) => fixed.includes("on")) && <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("التنبيه الذي لا يتغيّر زرّه يبقى مفعّلًا دائمًا.", "An alert whose switch cannot be changed always stays on.")}</p>}
          </Card>
        ))}
        <Card id="quiet" icon={Clock} title={t("وضع عدم الإزعاج", "Do not disturb")} sub={t("حدد الأوقات التي لا تريد فيها الإشعارات", "Choose when you don't want alerts")}>
          <div className={css.rows}>
            <SwitchRow id="quiet-on" label={t("تفعيل وضع عدم الإزعاج", "Turn on do not disturb")} hint={t("تبقى الإشعارات ظاهرة في قائمتك داخل سوقك.", "Alerts still appear in your list inside Souqak.")} on={form.quiet} change={quiet => setForm({ ...form, quiet })} />
          </div>
          <div className={css.times}>
            <Field id="quiet-from" label={t("من", "From")} error={fromError}><input {...about("quiet-from", fromError)} type="time" value={form.quietFrom} onChange={event => setForm({ ...form, quietFrom: event.target.value })} /></Field>
            <Field id="quiet-to" label={t("إلى", "To")} error={toError}><input {...about("quiet-to", toError)} type="time" value={form.quietTo} onChange={event => setForm({ ...form, quietTo: event.target.value })} /></Field>
          </div>
          <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("كل القنوات تنتظر نهاية هذه الفترة بتوقيت الرياض، ما عدا تنبيهات أمان حسابك.", "Every channel waits until this period ends, in Riyadh time. Only alerts about your account's security do not wait.")}</p>
        </Card>
        <div className={css.wide}>
          <Card id="channels" icon={Send} title={t("طريقة الإشعارات (القنوات)", "Alert channels")} sub={t("اختر القنوات التي تريد استقبال الإشعارات من خلالها", "Choose the channels that deliver your alerts")}>
            <table className={css.table} aria-labelledby="channels-title">
              <thead><tr><th scope="col">{t("نوع الإشعار", "Alert type")}</th>{channels.map(one => <th key={one} scope="col">{channelNames[one][lang]}</th>)}</tr></thead>
              <tbody>
                {cards.flatMap(({ rows }) => rows).map(row => {
                  const choice = form.choices[row.kind]!;
                  return (
                    <tr key={row.kind}>
                      <th scope="row">{name(row)}{!choice.on && <small>{t("متوقف من الأعلى", "Switched off above")}</small>}</th>
                      {channels.map(one => (
                        <td key={one}><label className={css.check}>
                          <input type="checkbox" aria-label={name(row) + ": " + channelNames[one][lang]} checked={choice[one]} disabled={!choice.on || row.fixed.includes(one)} onChange={event => choose(row.kind, one, event.target.checked)} />
                          <span aria-hidden="true">{channelNames[one][lang]}</span>
                        </label></td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("هذه القنوات لا ترسل شيئًا بعد: نحفظ اختيارك حتى تبدأ، وتصلك الإشعارات الآن داخل سوقك.", "These channels do not send anything yet: we keep your choice until they start, and for now alerts reach you inside Souqak.")}</p>
          </Card>
        </div>
      </div>
      <SaveBar lang={lang} saving={saving} />
      <Refused lang={lang} code={saving.trouble} own={own} />
    </form>
  );
}
