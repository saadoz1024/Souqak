import { redirect } from "next/navigation";
import { X } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { listNotices, openNotice, readSettings, type Notice, type NoticeList } from "../../../../lib/server/notifications";
import type { Member } from "../../../../lib/server/request";
import { FactoryLoadRetry } from "./factory-protected-request";
import { VendorNotificationSettings } from "./vendor-notification-settings";
import page from "./vendor-notifications.module.css";
import { openVendorPage, storeOf, vendorLang, type VendorQuery } from "./vendor-page";

const noticeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const detailId = "vendor-notification";

const filters = {
  all: { ar: "الكل", en: "All" },
  unread: { ar: "غير مقروءة", en: "Unread" },
  read: { ar: "مقروءة", en: "Read" },
} as const;
const subjects: Readonly<Record<string, { ar: string; en: string }>> = {
  account: { ar: "الحساب", en: "Account" },
  application: { ar: "طلب الانضمام", en: "Application" },
  order: { ar: "طلب", en: "Order" },
  product: { ar: "منتج", en: "Product" },
  conversation: { ar: "محادثة", en: "Conversation" },
  review: { ar: "تقييم", en: "Review" },
  "support-request": { ar: "طلب دعم", en: "Support request" },
};

/** One notice of this bell, or null. Newer notices can have pushed it off the page it was opened from. */
async function findNotice(member: Member, id: string, shown: NoticeList): Promise<Notice | null | "failed"> {
  const here = shown.items.find(item => item.id === id);
  if (here) return here;
  // Answers `missing` for a notice of somebody else, so only an own one is looked for.
  const own = await listNotices(member, { before: id, size: "1" });
  if (!own.ok) return own.code === "missing" ? null : "failed";
  let before: string | null = null;
  do {
    const found = await listNotices(member, { size: "50", ...(before && { before }) });
    if (!found.ok) return "failed";
    const notice = found.value.items.find(item => item.id === id);
    if (notice) return notice;
    before = found.value.next;
  } while (before);
  return null;
}

/** The stored notices of one store, or with `view=settings` what the person wants to be told. Nothing here marks a
 * notice as read. */
export async function VendorNotifications({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const idOf = (value: VendorQuery[string]) => typeof value === "string" && noticeId.test(value) ? value.toLowerCase() : "";
  const store = storeOf(query);
  const state = query.status === "unread" || query.status === "read" ? query.status : "all";
  const before = idOf(query.before);
  const notice = idOf(query.notice);
  const preferences = query.view === "settings";

  function address({ business = store, status = state, cursor = "", open = "" }:
    { business?: string; status?: string; cursor?: string; open?: string }) {
    const params = new URLSearchParams({ tab: "notifications" });
    if (business) params.set("store", business);
    if (status !== "all") params.set("status", status);
    if (cursor) params.set("before", cursor);
    if (open) params.set("notice", open);
    return `/vendor/home?${params}`;
  }
  // Settings belong to the person. The store only says which notifications page they came from.
  const settingsAddress = (business = store) => address({ business, status: "all" }) + "&view=settings";
  const current = (business = store) => preferences ? settingsAddress(business)
    : address({ business, cursor: before, open: notice });

  const title = preferences ? t("تفضيلات الإشعارات", "Notification preferences") : t("الإشعارات", "Notifications");
  const opened = await openVendorPage({ query, lang, title, here: current, tab: preferences ? "preferences" : "notifications",
    failure: t("تعذّر تحميل الإشعارات.", "Couldn’t load notifications.") });
  if (!opened.open) return opened.view;
  const { member, show, showForm, failed, denied } = opened;

  if (preferences) {
    const settings = await readSettings(member);
    if (!settings.ok) return settings.code === "denied" ? denied() : failed();
    // The account's own notices and a vendor's. The person can have others, for shopping or another business.
    const kinds = settings.value.kinds.filter(({ area }) => area === "account" || area === "vendor");
    return showForm(
      <VendorNotificationSettings lang={lang} settings={{ ...settings.value, kinds }} accountId={member.accountId} />);
  }

  const found = await listNotices(member, { ...(state !== "all" && { state }), ...(before && { before }) });
  if (!found.ok) return found.code === "denied" ? denied()
    : found.code === "missing" ? redirect(address({ open: notice })) : failed();
  const { items, next, unread } = found.value;

  const when = (at: string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB",
    { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(new Date(at));
  const badge = (item: Notice) => <span className={styles.badge} data-read={item.read}>
    {item.read ? t("مقروء", "Read") : t("غير مقروء", "Unread")}
  </span>;
  const words = (item: Notice) => lang === "ar"
    ? { title: item.titleAr, text: item.textAr } : { title: item.titleEn, text: item.textEn };

  async function detail(reader: Member) {
    const selected = notice ? await findNotice(reader, notice, found.ok ? found.value : { items: [], next: null, unread: 0 }) : null;
    const opened = selected && selected !== "failed" ? await openNotice(reader, selected.id).catch(() => undefined) : undefined;
    const subject = opened?.ok ? subjects[opened.value.type]?.[lang] : undefined;
    const unchecked = !opened || (!opened.ok && (opened.code === "unavailable" || opened.code === "unconfirmed"));
    return <section className={`${styles.panel} ${styles.detail}`} aria-labelledby={detailId}>
      <div className={page.head}>
        <h2 id={detailId} tabIndex={-1}>{selected && selected !== "failed" ? words(selected).title
          : selected ? t("تعذّر تحميل الإشعار.", "Couldn’t load the notification.")
          : t("هذا الإشعار غير متاح.", "This notification is unavailable.")}</h2>
        <a className={page.close} href={address({ cursor: before }) + (selected && selected !== "failed" ? `#notice-${selected.id}` : "")}
          aria-label={t("إغلاق الإشعار", "Close notification")}><X size={22} aria-hidden="true" /></a>
      </div>
      {selected === "failed" && <FactoryLoadRetry lang={lang} />}
      {selected && selected !== "failed" && <>
        <p>{words(selected).text}</p>
        <dl>
          <div><dt>{t("الحالة", "Status")}</dt><dd>{badge(selected)}</dd></div>
          <div><dt>{t("الوقت", "Time")}</dt><dd><time dateTime={selected.at}>{when(selected.at)}</time></dd></div>
          <div><dt>{t("السجل المرتبط", "Linked record")}</dt><dd>{subject
            ?? (unchecked ? t("تعذّر التحقق منه", "Couldn’t be checked") : t("غير متاح هنا", "Not available here"))}</dd></div>
        </dl>
      </>}
    </section>;
  }

  return show(<>
    {query.notice !== undefined && await detail(member)}
    <section className={styles.panel} aria-label={title}>
      <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية الإشعارات", "Filter notifications")}>
        {(["all", "unread", "read"] as const).map(key => <a key={key} href={address({ status: key })}
          aria-current={key === state ? "true" : undefined}>{filters[key][lang]}</a>)}
      </nav>
      <p className={styles.results}>{t("غير المقروءة", "Unread")} · <bdi data-testid="unread-count">{unread}</bdi></p>
      {items.length ? <ul className={page.list}>{items.map(item => <li key={item.id} data-read={item.read}>
        <a id={`notice-${item.id}`} className={page.open} aria-current={item.id === notice ? "true" : undefined}
          href={address({ cursor: before, open: item.id }) + "#" + detailId}>{words(item).title}</a>
        {badge(item)}
        <p>{words(item).text}</p>
        <time dateTime={item.at}>{when(item.at)}</time>
      </li>)}</ul> : <p className={styles.empty}>{state === "all" && !before
        ? t("لا توجد إشعارات.", "No notifications.") : t("لا توجد إشعارات مطابقة.", "No matching notifications.")}</p>}
      {(before || next) && <nav className={page.links} aria-label={t("صفحات الإشعارات", "Notification pages")}>
        {before && <a href={address({})}>{t("الأحدث", "Newest")}</a>}
        {next && <a href={address({ cursor: next })}>{t("الإشعارات الأقدم", "Older notifications")}</a>}
      </nav>}
    </section>
  </>);
}
