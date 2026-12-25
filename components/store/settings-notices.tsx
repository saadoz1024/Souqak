"use client";
// Which notices reach a person, through which channels, and when they wait (V035). The choices belong to the person, not to the store.
import { Clock, Info, MessageSquare, Send, ShoppingBag, Wallet, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { channels, drawnChannels, drawnNotices, noticeChanges, noticesFormOf, quietError, saveNotices, type Channel, type Notices } from "../../lib/settings";
import { about, Card, Field, goTo, Head, Refused, SaveBar, SwitchRow, useSaving } from "./settings";
import css from "./settings-notices.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
type Kind = typeof drawnNotices[keyof typeof drawnNotices][number];
/** Drawn "New request" is the server's request to return a product. A message has two names in the drawing and one here. */
const names: Record<Kind, Words> = {
  "vendor.return.new": { ar: "طلب إرجاع جديد", en: "New return request" }, "vendor.review.new": { ar: "تقييم أو مراجعة جديدة", en: "New rating or review" },
  "vendor.message.new": { ar: "رسالة من عميل", en: "Message from a customer" }, "vendor.payment.received": { ar: "استلام دفعة جديدة", en: "New payment received" },
  "vendor.payment.failed": { ar: "فشل عملية الدفع", en: "Payment failed" }, "vendor.payout.sent": { ar: "تحويل الأرباح إلى حسابك", en: "Earnings sent to your account" },
  "vendor.order.new": { ar: "طلب جديد", en: "New order" }, "vendor.order.confirmed": { ar: "تم تأكيد الطلب", en: "Order confirmed" },
  "vendor.order.shipped": { ar: "تم شحن الطلب", en: "Order shipped" }, "vendor.order.delivered": { ar: "تم تسليم الطلب", en: "Order delivered" },
};
const channelNames: Record<typeof channels[number], Words> = {
  email: { ar: "البريد الإلكتروني", en: "Email" }, sms: { ar: "رسائل SMS", en: "SMS messages" }, push: { ar: "الإشعارات الفورية", en: "Push alerts" },
};
const cards: { id: keyof typeof drawnNotices; icon: LucideIcon; title: Words; sub: Words }[] = [
  { id: "customers", icon: MessageSquare, title: { ar: "إشعارات العملاء", en: "Customer alerts" }, sub: { ar: "تنبيهات متعلقة بتفاعلات العملاء", en: "Alerts about customer activity" } },
  { id: "payments", icon: Wallet, title: { ar: "إشعارات الدفع والأرباح", en: "Payment and earnings alerts" }, sub: { ar: "تنبيهات متعلقة بالمدفوعات والأرباح", en: "Alerts about payments and earnings" } },
  { id: "orders", icon: ShoppingBag, title: { ar: "إشعارات الطلبات", en: "Order alerts" }, sub: { ar: "تنبيهات متعلقة بحالة الطلبات", en: "Alerts about order status" } },
];
const own: Record<string, Words> = { stale: { ar: "غُيّرت هذه الإعدادات من نافذة أو جهاز آخر قبل حفظك، فلم يُحفظ شيء.", en: "These settings were changed in another window or on another device before you saved, so nothing was saved." } };

export function NoticeSettings({ lang, account, first }: { lang: Locale; account: string; first: Notices }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first), [form, setForm] = useState(() => noticesFormOf(first)), [tried, setTried] = useState(false);
  const saving = useSaving(Object.keys(noticeChanges(stored, form)).length > 0);
  const row = (kind: string) => stored.kinds.find(one => one.kind === kind), bad = tried ? quietError(form) : "";
  const missing = t("اختر الوقت.", "Choose the time.");
  const fromError = bad === "from" ? missing : undefined, toError = bad === "to" ? missing : bad === "same" ? t("اختر وقتاً غير وقت البداية.", "Choose a time other than the start.") : undefined;
  const choose = (kind: string, name: Channel, on: boolean) => setForm({ ...form, choices: { ...form.choices, [kind]: { ...form.choices[kind]!, [name]: on } } });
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
      <Head title={t("الإشعارات", "Notifications")} sub={t("تحكم في التنبيهات التي تصلك من المنصة. اختياراتك لك وحدك وفي كل متاجرك.", "Control the alerts you receive from the platform. Your choices are yours alone, in all your stores.")} />
      <div className={css.grid}>
        {cards.map(({ id, icon, title, sub }) => (
          <Card key={id} id={"about-" + id} icon={icon} title={title[lang]} sub={sub[lang]}>
            <div className={css.rows}>
              {drawnNotices[id].map(kind => {
                const now = row(kind);
                return now && <SwitchRow key={kind} id={kind} on={form.choices[kind]!.on} off={now.fixed.includes("on")} change={on => choose(kind, "on", on)}
                  label={<>{names[kind][lang]}{now.important && <> <span className={css.badge}>{t("مهم", "Important")}</span></>}</>} />;
              })}
            </div>
            {id === "payments" && <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("لا تُرسل هذه التنبيهات بعد. وعندما يبدأ إرسالها تبقى مفعّلة دائماً.", "These alerts are not sent yet. Once they are, they always stay on.")}</p>}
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
              <thead><tr><th scope="col">{t("نوع الإشعار", "Alert type")}</th>{channels.map(name => <th key={name} scope="col">{channelNames[name][lang]}</th>)}</tr></thead>
              <tbody>
                {drawnChannels.map(kind => {
                  const now = row(kind), choice = form.choices[kind];
                  return now && choice && (
                    <tr key={kind}>
                      <th scope="row">{names[kind][lang]}{!choice.on && <small>{t("متوقف من الأعلى", "Switched off above")}</small>}</th>
                      {channels.map(name => (
                        <td key={name}><label className={css.check}>
                          <input type="checkbox" aria-label={names[kind][lang] + ": " + channelNames[name][lang]} checked={choice[name]} disabled={!choice.on || now.fixed.includes(name)} onChange={event => choose(kind, name, event.target.checked)} />
                          <span aria-hidden="true">{channelNames[name][lang]}</span>
                        </label></td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("لن تصلك إشعارات عبر القنوات غير المفعلة. وهذه القنوات لا ترسل شيئاً بعد: نحفظ اختيارك حتى تبدأ، وتصلك الإشعارات الآن داخل سوقك.", "You won't get alerts on channels that are off. These channels do not send anything yet: we keep your choice until they start, and for now alerts reach you inside Souqak.")}</p>
          </Card>
        </div>
      </div>
      <SaveBar lang={lang} saving={saving} />
      <Refused lang={lang} code={saving.trouble} own={own} />
    </form>
  );
}
