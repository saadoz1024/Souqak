import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { X } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { permits } from "../../../../lib/membership";
import { listNotices, openNotice, readSettings, type Notice, type NoticeList } from "../../../../lib/server/notifications";
import { accountHeader, accounts, type Business, type Member } from "../../../../lib/server/request";
import { FactoryAccess, FactoryLoadRetry, FactoryProtected } from "./factory-protected-request";
import { VendorNotificationSettings } from "./vendor-notification-settings";
import page from "./vendor-notifications.module.css";

type Search = Record<string, string | string[] | undefined>;
const noticeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const storeId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const detailId = "vendor-notification";
const sessionBinding = (cookie: string) => createHash("sha256").update("vendor-notifications\0").update(cookie).digest("hex");

/** The rights behind the order and product lists of the vendor home. As in lib/demo-policy.ts, one that is
 * missing refuses the whole home. The right behind the third list, the notices, is checked by listNotices(). */
const required = ["vendor.order.read", "vendor.catalog.read"];
const mayOpen = ({ active, permissions }: Business) => active && required.every(name => permissions.includes(name));
const mayRead = (member: Member) => required.every(name =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, name, member.merchantId));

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

/** Whether the vendor home may link to the page below for the person who is signed in. */
export async function canOpenVendorNotifications() {
  if (!process.env.SOUQAK_DATABASE_URL) return false;
  try {
    const running = await accounts();
    const businesses = await running?.who.businesses(await headers());
    return businesses?.some(mayOpen) ?? false;
  } catch {
    console.error("The vendor home could not check the notifications link.");
    return false;
  }
}

/** The stored notices of one store, or with `view=settings` what the person wants to be told. Nothing here marks a
 * notice as read. */
export async function VendorNotifications({ query }: { query: Search }) {
  const jar = await cookies();
  const sent = await headers();
  const lang = jar.get("souqak-lang")?.value === "en" ? "en" : "ar";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const idOf = (value: Search[string]) => typeof value === "string" && noticeId.test(value) ? value.toLowerCase() : "";
  const store = typeof query.store === "string" && storeId.test(query.store) ? query.store : "";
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

  const listTitle = t("الإشعارات", "Notifications");
  const settingsTitle = t("تفضيلات الإشعارات", "Notification preferences");
  const title = preferences ? settingsTitle : listTitle;
  const frame = (content: React.ReactNode) => <main className="overview">
    <title>{`${title} | ${t("سوقك", "Souqak")}`}</title>
    <div className={`${styles.home} ${page.page}`} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <nav className={page.links} aria-label={t("التنقل في لوحة التاجر", "Vendor dashboard navigation")}>
        <a href="/vendor/home">{t("نظرة عامة", "Overview")}</a>
        <a href={address({ status: "all" })} aria-current={preferences ? undefined : "page"}>{listTitle}</a>
        <a href={settingsAddress()} aria-current={preferences ? "page" : undefined}>{settingsTitle}</a>
        <a href={"/vendor/conversations?lang=" + lang}>{t("الرسائل", "Messages")}</a>
      </nav>
      <h1>{title}</h1>
      {content}
    </div>
  </main>;
  const problem = (message: string, retry = false) => frame(<div className={styles.empty}>
    <p role="alert">{message}</p>
    {retry && <FactoryLoadRetry lang={lang} />}
  </div>);
  const failed = () => problem(t("تعذّر تحميل الإشعارات.", "Couldn’t load notifications."), true);
  const denied = () => problem(t("لا يمكنك عرض هذه اللوحة.", "You can’t view this dashboard."));
  const signIn = () => redirect("/sign-in?next=" + encodeURIComponent(current()) +
    (jar.getAll().some(({ name }) => name.startsWith("souqak-session")) ? "&ended=1" : ""));

  const running = await accounts().catch(() => undefined);
  if (!running) return failed();
  if (query.store !== undefined && !store) return denied();
  const businesses = await running.who.businesses(sent).catch(() => undefined);
  if (businesses === undefined) return failed();
  if (businesses === null) return signIn();
  const choices = businesses.filter(mayOpen);
  if (!store && choices.length > 1) return frame(<section className={styles.panel}>
    <h2>{t("اختر المتجر", "Choose a store")}</h2>
    <ul className={page.list}>{choices.map(({ id, name }) => <li key={id}>
      <a className={page.open} href={current(id)}><bdi>{name[lang]}</bdi></a>
    </li>)}</ul>
  </section>);
  const business = store ? choices.find(({ id }) => id === store) : choices[0];
  if (!business) return denied();
  if (!store) redirect(current(business.id));

  const member = await running.who.member(sent, business.id).catch(() => undefined);
  if (member === undefined) return failed();
  const signed = running.cookie.read(sent);
  if (member === null || !signed) return signIn();
  if (!mayRead(member)) return denied();
  const openedFor = member.accountId;
  const binding = sessionBinding(signed);
  async function verifyAccess(): Promise<"allowed" | "ended" | "failed"> {
    "use server";
    try {
      const now = await accounts();
      if (!now) return "failed";
      const incoming = new Headers(await headers());
      const presented = now.cookie.read(incoming);
      if (!presented || sessionBinding(presented) !== binding) return "ended";
      incoming.set(accountHeader, openedFor);
      const held = await now.who.businesses(incoming);
      return held?.some(item => item.id === store && mayOpen(item)) ? "allowed" : "ended";
    } catch {
      return "failed";
    }
  }

  if (preferences) {
    const settings = await readSettings(member);
    if (!settings.ok) return settings.code === "denied" ? denied() : failed();
    // The account's own notices and a vendor's. The person can have others, for shopping or another business.
    const kinds = settings.value.kinds.filter(({ area }) => area === "account" || area === "vendor");
    return frame(<FactoryAccess lang={lang} verifyAction={verifyAccess}>
      <VendorNotificationSettings lang={lang} settings={{ ...settings.value, kinds }} accountId={openedFor} />
    </FactoryAccess>);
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

  return frame(<FactoryAccess lang={lang} verifyAction={verifyAccess}>
    <FactoryProtected>
      <p className={styles.caption}><bdi>{business.name[lang]}</bdi></p>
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
    </FactoryProtected>
  </FactoryAccess>);
}
