import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { X } from "lucide-react";
import { FactoryOverviewPresentation, FactoryPresentationHeading } from "../../../../components/dashboards/factory-overview-presentation";
import { FactoryRequestsPresentation } from "../../../../components/dashboards/factory-requests-presentation";
import styles from "../../../../components/dashboards/factory-home.module.css";
import { changeManufacturing, listManufacturing, readManufacturing, readRequestFiles, type FactoryRequest, type Label } from "../../../../lib/server/manufacturing";
import { mayRejectLocalFactoryRequest } from "../../../../lib/server/local-factory-rejection";
import { listNotices, openNotice, subjectChecks } from "../../../../lib/server/notifications";
import { accountHeader, accounts, type Business, type Member } from "../../../../lib/server/request";
import { permits } from "../../../../lib/membership";
import { FactoryAccess, FactoryAccessStatus, FactoryLoadRetry, FactoryProtected, FactoryProtectedRequest, FactoryRequestPanel } from "./factory-protected-request";
import { FactoryRequestDetail } from "./factory-request-detail";
import type { RejectionAttempt, RejectionReply } from "./factory-request-rejection";
import connected from "./factory-connected.module.css";
import drawer from "./factory-request-drawer.module.css";

type Search = Record<string, string | string[] | undefined>;
type RequestRow = Pick<FactoryRequest, "id" | "number" | "status"> & { productType: Label | null };
type RequestPage = {
  items: RequestRow[]; page: number; pageSize: number; total: number;
  counts: Record<"new" | "progress" | "completed" | "cancelled", number>;
};
const path = "/factory/home";
const home = `overview ${styles.home} ${connected.connected}`;
const offerId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const storeId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sessionBinding = (cookie: string) => createHash("sha256").update("factory-quote-draft\0").update(cookie).digest("hex");
const draftStatus = (status: string) =>
  status === "new" || status === "review" || status === "ready" || status === "quoted";
/** The page and its recheck must agree on which stores a person may open. */
const mayOpen = ({ active, permissions }: Business) => active && permissions.includes("factory.request.read");
const mayDraft = (member: Member) =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, "factory.request.quote", member.merchantId);
const states = {
  new: { ar: "جديد", en: "New" },
  progress: { ar: "قيد العمل", en: "In progress" },
  completed: { ar: "مكتمل", en: "Completed" },
  cancelled: { ar: "ملغى", en: "Cancelled" },
  review: { ar: "قيد المراجعة", en: "In review" },
  ready: { ar: "جاهز للتسعير", en: "Ready to quote" },
  quoted: { ar: "تم التسعير", en: "Quoted" },
  accepted: { ar: "مقبول", en: "Accepted" },
  production: { ar: "قيد الإنتاج", en: "In production" },
  rejected: { ar: "مرفوض", en: "Rejected" },
  closed: { ar: "مغلق", en: "Closed" },
} as const;

export function isFactoryRequestLink(query: Search) {
  return query.view === "protected" || query.store !== undefined ||
    (typeof query.request === "string" && offerId.test(query.request));
}

export async function FactoryRequestLink({ query }: { query: Search }) {
  const jar = await cookies();
  const sent = await headers();
  const lang = jar.get("souqak-lang")?.value === "en" ? "en" : "ar";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const filters = new URLSearchParams();
  if (typeof query.status === "string" && Object.hasOwn(states, query.status)) filters.set("status", query.status);
  if (typeof query.month === "string" && /^2[01]\d\d-(?:0[1-9]|1[0-2])$/.test(query.month)) filters.set("month", query.month);
  if (typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page)) filters.set("page", query.page);
  const store = typeof query.store === "string" && storeId.test(query.store) ? query.store : "";
  const id = typeof query.request === "string" && offerId.test(query.request) ? query.request : "";

  const overview = query.tab === "home" && !id;
  const notificationTab = query.tab === "notifications" && !id;
  const landing = overview ? "home" : notificationTab ? "notifications" : "requests";
  const notice = notificationTab && typeof query.notice === "string" && offerId.test(query.notice) ? query.notice.toLowerCase() : "";
  const before = notificationTab && typeof query.before === "string" && offerId.test(query.before) ? query.before.toLowerCase() : "";

  function address(factory = store, request = id, page = filters.get("page"), tab = landing, notification = "", cursor = "") {
    const params = new URLSearchParams(filters);
    params.set("tab", tab);
    params.set("view", "protected");
    if (factory) params.set("store", factory);
    if (request) params.set("request", request);
    if (page && page !== "1") params.set("page", page);
    else params.delete("page");
    if (notification) params.set("notice", notification);
    if (cursor) params.set("before", cursor);
    return `${path}?${params}`;
  }
  const currentAddress = (factory = store) => address(factory, id, filters.get("page"), landing, notice, before);
  const notificationsHref = (notification = "", cursor = "") =>
    address(store, "", filters.get("page"), "notifications", notification, cursor);
  const overviewHref = address(store, "", filters.get("page"), "home");
  const listHref = address(store, "", filters.get("page"), "requests");
  const workTitle = t("طلبات التصنيع", "Manufacturing requests");
  const notificationsTitle = t("الإشعارات", "Notifications");
  const overviewTitle = t("لوحة المصنع", "Factory overview");
  const noticeTarget = "factory-notification-result";

  const presentation = (content: React.ReactNode) => (
    <FactoryRequestsPresentation lang={lang} heading={
      <div className={styles.listTitle}><FactoryPresentationHeading title={overview ? overviewTitle : notificationTab ? notificationsTitle : workTitle} /></div>
    }><div className={styles.listPage}>{content}</div></FactoryRequestsPresentation>
  );
  const frame = (content: React.ReactNode) => <main className={home}>{presentation(content)}</main>;
  const unavailable = t("الطلب غير متاح.", "Request unavailable.");
  const failed = t("تعذّر تحميل طلبات التصنيع.", "Couldn’t load manufacturing requests.");
  const denied = t("لا يمكنك عرض طلبات هذا المصنع.", "You can’t view requests for this factory.");
  const alertTarget = id ? "factory-linked-request" : notificationTab && query.notice !== undefined ? noticeTarget : undefined;
  /** Retry only for what could not be loaded: asking again does not change a refusal. */
  const problem = (message: string, target: string | undefined, retry: boolean) => <div className={styles.empty}>
    <p role="alert" id={target} tabIndex={target ? -1 : undefined}>{message}</p>
    {retry && <FactoryLoadRetry lang={lang} />}
  </div>;
  const notices = (message: string) => frame(problem(message, alertTarget, message === failed));
  const signIn = () => redirect("/sign-in?next=" + encodeURIComponent(currentAddress()) +
    (jar.getAll().some(({ name }) => name.startsWith("souqak-session")) ? "&ended=1" : ""));

  const running = await accounts().catch(() => undefined);
  if (running === undefined) return notices(failed);
  if (!running) return notices(t("طلبات التصنيع غير متاحة هنا.", "Manufacturing requests are unavailable here."));
  if (query.store !== undefined && !store) return notices(denied);

  const businesses = await running.who.businesses(sent).catch(() => undefined);
  if (businesses === undefined) return notices(failed);
  if (businesses === null) return signIn();
  const choices = businesses.filter(mayOpen);
  if (!store && choices.length > 1) {
    return frame(<section aria-label={t("اختر المصنع", "Choose a factory")}>
      <h2>{t("اختر المصنع", "Choose a factory")}</h2>
      <ul>{choices.map(factory => <li key={factory.id}>
        <a className={styles.protected} href={currentAddress(factory.id)}><bdi>{factory.name[lang]}</bdi></a>
      </li>)}</ul>
    </section>);
  }
  const factory = store ? choices.find(choice => choice.id === store) : choices[0];
  if (!factory) return notices(denied);
  if (!store) redirect(currentAddress(factory.id));

  const member = await running.who.member(sent, factory.id).catch(() => undefined);
  if (member === undefined) return notices(failed);
  if (member === null) return signIn();
  const signed = running.cookie.read(sent);
  if (!signed) return signIn();
  const openedFor = member.accountId;
  const binding = sessionBinding(signed);
  const canQuote = mayDraft(member);
  const canReject = mayRejectLocalFactoryRequest(running.origin, member);
  /** `openedStatus` is null when the page shows no request. `openedFiles` is what it shows of the files of one. */
  const verifyAccess = (openedStatus: FactoryRequest["status"] | null, openedFiles?: string) => async (duringConfirmation: boolean): Promise<"allowed" | "ended" | "failed"> => {
    "use server";
    try {
      const current = await accounts();
      if (!current) return "failed";
      const incoming = new Headers(await headers());
      const presented = current.cookie.read(incoming);
      if (!presented || sessionBinding(presented) !== binding) return "ended";
      incoming.set(accountHeader, openedFor);
      const businesses = await current.who.businesses(incoming);
      if (!businesses?.some(business => business.id === store && mayOpen(business))) return "ended";
      if (openedStatus === null) return "allowed";
      const actor = await current.who.member(incoming, store);
      if (!actor) return "ended";
      const offer = await readManufacturing("factory", actor, id);
      if (!offer.ok) return offer.code === "unavailable" ? "failed" : "ended";
      if (canReject && !mayRejectLocalFactoryRequest(current.origin, actor)) return "ended";
      if (mayDraft(actor) !== canQuote) return "ended";
      // The dialog resolves status changes through the revision and exact replay.
      if (offer.value.status !== openedStatus && !(duringConfirmation === true && canReject)) return "ended";
      // Nothing old can be on the page, and a reload would discard a quote draft. Retry on the page loads them.
      if (openedFiles === undefined) return "allowed";
      // A file that was removed must not stay on the page, and a new one belongs on it.
      const files = await readRequestFiles(actor, offer.value.id).catch(() => undefined);
      if (files === undefined) return "failed";
      return JSON.stringify(files) === openedFiles ? "allowed" : "ended";
    } catch {
      return "failed";
    }
  };
  /** The place stays without the name, so that the links beside it do not move. */
  const factoryName = <bdi><FactoryProtected>{factory.name[lang]}</FactoryProtected></bdi>;
  if (notificationTab) {
    const back = <a className={styles.protected} href={listHref}>{t("العودة إلى الطلبات", "Back to requests")}</a>;
    const failedNotice = (message: string, retry = false) => frame(<>
      {back}
      {problem(message, noticeTarget, retry)}
    </>);
    const loadFailed = t("تعذّر تحميل الإشعارات.", "Couldn’t load notifications.");
    const missingNotice = t("الطلب المرتبط بهذا الإشعار غير متاح.", "The request linked to this notification is unavailable.");
    if (query.notice !== undefined) {
      const opened = await openNotice(member, notice, { manufacturing: subjectChecks.manufacturing }).catch(() => undefined);
      if (!opened || (!opened.ok && (opened.code === "unavailable" || opened.code === "unconfirmed"))) return failedNotice(loadFailed, true);
      if (!opened.ok || opened.value.type !== "manufacturing") return failedNotice(missingNotice);
      redirect(address(store, opened.value.id, filters.get("page"), "requests") + "#factory-linked-request");
    }
    const found = await listNotices(member, before ? { before } : {});
    if (!found.ok) return failedNotice(found.code === "denied" ? denied : loadFailed, found.code === "unavailable" || found.code === "unconfirmed");
    const items = found.value.items.filter(item => /^factory\.(?:request|quote|production|batch)\./.test(item.kind));
    return frame(<FactoryAccess lang={lang} verifyAction={verifyAccess(null)}>
      <div className={styles.bar}>{factoryName}{back}</div>
      <FactoryProtected>{items.length ? <ul className={styles.noticeList}>{items.map(item => (
        <li key={item.id}>
          <a className={styles.protected} href={notificationsHref(item.id) + "#" + noticeTarget}>{lang === "ar" ? item.titleAr : item.titleEn}</a>
          <p>{lang === "ar" ? item.textAr : item.textEn}</p>
        </li>
      ))}</ul> : <p className={styles.empty}>{t("لا توجد إشعارات تصنيع.", "No manufacturing notifications.")}</p>}
        {found.value.next && <a className={styles.protected} href={notificationsHref("", found.value.next)}>
          {t("الإشعارات الأقدم", "Older notifications")}
        </a>}
      </FactoryProtected>
    </FactoryAccess>);
  }
  const [list, selected] = await Promise.all([
    listManufacturing("factory", member, filters),
    id ? readManufacturing("factory", member, id) : null,
  ]);
  if (!list.ok) return notices(list.code === "denied" ? denied : failed);
  if (selected && !selected.ok && selected.code === "denied") return notices(denied);

  const { items, page, pageSize, total, counts } = list.value as RequestPage;
  if (overview) {
    return <main className={`${home} ${styles.overviewPage}`}>
      <FactoryAccess lang={lang} verifyAction={verifyAccess(null)} status={false}>
        <FactoryOverviewPresentation lang={lang} heading={
          <FactoryPresentationHeading title={overviewTitle} description={factoryName} />
        } quickActions={<div className={styles.requestNeighbours}>
          <a className={styles.protected} href={listHref}>{workTitle}</a>
          <a className={styles.protected} href={notificationsHref()}>{notificationsTitle}</a>
        </div>}
        recentRequests={<>
          <FactoryAccessStatus lang={lang} />
          <FactoryProtected><dl className={styles.detail}>{(["new", "progress", "completed", "cancelled"] as const).map(key => (
            <div key={key}><dt>{states[key][lang]}</dt><dd><bdi>{counts[key]}</bdi></dd></div>
          ))}</dl></FactoryProtected>
        </>} />
      </FactoryAccess>
    </main>;
  }
  const request = selected?.ok ? selected.value : null;
  const reject = request && canReject && draftStatus(request.status) ? {
    number: request.number, revision: request.revision, quoted: request.status === "quoted",
    submit: async (attempt: RejectionAttempt): Promise<RejectionReply> => {
      "use server";
      const current = await accounts();
      if (!current) return { outcome: "ended" };
      const incoming = new Headers(await headers());
      const presented = current.cookie.read(incoming);
      if (incoming.get("origin") !== current.origin || !presented || sessionBinding(presented) !== binding)
        return { outcome: "ended" };
      incoming.set(accountHeader, openedFor);
      const businesses = await current.who.businesses(incoming);
      if (!businesses?.some(business => business.id === store && mayOpen(business))) return { outcome: "ended" };
      const actor = await current.who.member(incoming, store);
      if (!actor || !mayRejectLocalFactoryRequest(current.origin, actor)) return { outcome: "ended" };
      const reason = typeof attempt?.reason === "string" ? attempt.reason.trim() : "";
      if (!reason) return { outcome: "invalid" };
      const result = await changeManufacturing("factory", actor, id, {
        action: "reject", key: attempt.key, revision: attempt.revision, reason,
      });
      if (result.ok) return { outcome: "saved" };
      switch (result.code) {
        case "unconfirmed": case "unavailable": case "invalid":
          return { outcome: result.code };
        case "stale": case "status": case "reused": {
          const fresh = await readManufacturing("factory", actor, id);
          if (!fresh.ok) return { outcome: fresh.code === "unavailable" ? "unavailable" : "ended" };
          if (result.code === "reused" || !draftStatus(fresh.value.status)) return { outcome: "changed" };
          return { outcome: "review", revision: fresh.value.revision, quoted: fresh.value.status === "quoted" };
        }
        default:
          return { outcome: "ended" };
      }
    },
  } : undefined;
  /** Undefined when they could not be loaded. The rest of the request is still worth showing. */
  const files = request && await readRequestFiles(member, request.id).catch(() => undefined);
  const closed = request?.status === "closed" || request?.status === "rejected" || request?.status === "completed";
  const index = items.findIndex(item => item.id === request?.id);
  const status = filters.get("status");
  const hasDrafts = canQuote && index >= 0 && counts.new + counts.progress > 0 &&
    (!status || status === "progress" || draftStatus(status));

  async function neighbour(actor: Member, direction: -1 | 1) {
    let targetPage = page;
    let rows = direction < 0 ? items.slice(0, index).reverse() : items.slice(index + 1);
    const lastPage = Math.min(99_999, Math.ceil(total / pageSize));
    const query = new URLSearchParams(filters);
    for (;;) {
      const target = rows.find(item => draftStatus(item.status));
      if (target) return address(store, target.id, String(targetPage)) + "#factory-linked-request";
      targetPage += direction;
      if (targetPage < 1 || targetPage > lastPage) return null;
      query.set("page", String(targetPage));
      const result = await listManufacturing("factory", actor, query);
      if (!result.ok) return null;
      const next = (result.value as RequestPage).items;
      rows = direction < 0 ? [...next].reverse() : next;
    }
  }

  const [previous, next] = hasDrafts ? await Promise.all([neighbour(member, -1), neighbour(member, 1)]) : [null, null];
  const rowHref = index >= 0 ? `${listHref}#factory-request-row-${items[index].id}` : listHref;
  const back = <a className={drawer.close} href={rowHref}>
    <X size={28} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة إلى الطلبات", "Back to requests")}</span>
  </a>;
  const drafting = request !== null && canQuote && draftStatus(request.status);
  const panel = query.request !== undefined && <FactoryRequestPanel lang={lang} closeHref={rowHref}>
    <section aria-labelledby="factory-linked-request" className={`${styles.detail} ${drawer.request}`}>
      {request ? <FactoryProtectedRequest key={request.id} lang={lang} draft={drafting} rejection={reject} listHref={rowHref} back={back}
        status={<span className={styles.badge} data-state={request.status}>{states[request.status][lang]}</span>}
        title={<>{request.specification.productType?.[lang] ?? t("طلب التصنيع", "Manufacturing request")} <bdi>#{request.number}</bdi></>}>
        {(previous || next) && <nav className={styles.requestNeighbours} aria-label={t("التنقل بين الطلبات المؤهلة", "Eligible requests")}>
          {previous && <a rel="prev" className={styles.protected} href={previous}>{t("الطلب السابق", "Previous request")}</a>}
          {next && <a rel="next" className={styles.protected} href={next}>{t("الطلب التالي", "Next request")}</a>}
        </nav>}
        <FactoryRequestDetail request={request} files={files} lang={lang} />
        {closed && <p role="status">{t("هذا الطلب لا يقبل إجراءات أخرى.", "This request no longer accepts actions.")}</p>}
      </FactoryProtectedRequest> : <header className={drawer.header}>
        {back}
        <h2 id="factory-linked-request" tabIndex={-1}>{unavailable}</h2>
      </header>}
      {!request && <FactoryAccessStatus lang={lang} />}
      {selected && !selected.ok && selected.code === "unavailable" && <div>
        <p role="alert">{failed}</p>
        <FactoryLoadRetry lang={lang} />
      </div>}
    </section>
  </FactoryRequestPanel>;
  const requests = <>
    <div className={styles.bar}>{factoryName}
      <a className={styles.protected} href={overviewHref}>{t("العودة إلى لوحة المصنع", "Back to factory overview")}</a>
      <a className={styles.protected} href={notificationsHref()}>{notificationsTitle}</a>
    </div>
    <form method="get" action={path} className={`${styles.filters} ${styles.protectedFilters}`}>
      <input type="hidden" name="tab" value="requests" />
      <input type="hidden" name="view" value="protected" />
      <input type="hidden" name="store" value={store} />
      <label>{t("الحالة", "Status")} <select name="status" defaultValue={filters.get("status") ?? ""}>
        <option value="">{t("كل الحالات", "All statuses")}</option>
        {Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label[lang]}</option>)}
      </select></label>
      <label>{t("الشهر", "Month")} <input type="month" name="month" defaultValue={filters.get("month") ?? ""} /></label>
      <button type="submit" className={styles.link}>{t("تطبيق الفلاتر", "Apply filters")}</button>
    </form>
    <FactoryProtected>{items.length ? <div className={styles.card}><table className={styles.records} aria-label={t("طلبات التصنيع", "Manufacturing requests")}>
      <thead><tr><th scope="col">{t("الطلب", "Request")}</th><th scope="col">{t("الحالة", "Status")}</th></tr></thead>
      <tbody>{items.map(item => <tr key={item.id}>
        <td><a id={`factory-request-row-${item.id}`} className={styles.protected} href={address(store, item.id) + "#factory-linked-request"}>
          {item.productType?.[lang] ?? t("طلب التصنيع", "Manufacturing request")} <bdi>#{item.number}</bdi>
        </a></td>
        <td data-label={t("الحالة", "Status")}>{states[item.status][lang]}</td>
      </tr>)}</tbody>
    </table></div> : <p className={styles.empty}>{t("لا توجد طلبات مطابقة.", "No matching requests.")}</p>}
    {(page > 1 || page * pageSize < total) && <nav className={styles.bar} aria-label={t("صفحات الطلبات", "Request pages")}>
      {page > 1 && <a className={styles.protected} href={address(store, "", String(page - 1))}>{t("السابق", "Previous")}</a>}
      {page * pageSize < total && <a className={styles.protected} href={address(store, "", String(page + 1))}>{t("التالي", "Next")}</a>}
    </nav>}</FactoryProtected>
  </>;
  const verify = verifyAccess(request?.status ?? null, JSON.stringify(files));
  if (!panel) return frame(<FactoryAccess lang={lang} verifyAction={verify}>{requests}</FactoryAccess>);
  // The request comes first, so that a phone, a keyboard and a screen reader meet it before the list.
  return <main className={home}>
    <FactoryAccess lang={lang} verifyAction={verify} status={false}>
      <div className={drawer.over} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
        {panel}
        {presentation(<div className={drawer.list}>{requests}</div>)}
      </div>
    </FactoryAccess>
  </main>;
}
