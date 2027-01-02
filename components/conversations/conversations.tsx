"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { SupplierNavigation } from "../store/supplier-frame";
import { MenuIcon, type MenuIconName } from "../store/dashboard-icons";
import { ArrowLeft, Bell, ChevronDown, CircleUserRound, Ellipsis, FilePenLine, History, House, MessageSquareText, Search, ShoppingCart, Star } from "lucide-react";
import {
  conversationReplyLimit,
  type ConversationArea,
  type ConversationsRequest,
} from "../../lib/conversations-contract";
import { copy, type ConversationLocale } from "./copy";
import {
  filterConversations,
  updateDraft,
  type ConversationFilter,
  type Draft,
} from "./model";
import {
  createInvestorConversationReader,
  type InvestorRequest,
  type InvestorView,
} from "./investor-reader";
import { createConversationReader, type ConversationView } from "./reader";
import styles from "./conversations.module.css";
import investorStyles from "./investor-conversations.module.css";

type Props = { area: ConversationArea; initialLocale: ConversationLocale } & (
  | { area: "investor"; useInvestorReader: true; syntheticInvestor?: true; cart?: { count?: number }; noticeCount?: number }
  | { useInvestorReader?: false; syntheticInvestor?: never; cart?: never; noticeCount?: never }
);
type Request = ConversationsRequest | InvestorRequest;
type View = ConversationView | InvestorView;

const listRequest = { action: "list" } as const;
const filters = ["all", "unread", "favorite"] as const;
const phoneThreadKey = "souqakInvestorThread";
const phoneLayout = "(max-width: 690px)";
const investorSections: ReadonlyArray<readonly [MenuIconName, string, string]> = [
  ["box", "الطلبات", "Orders"],
  ["bag", "المنتجات", "Products"],
  ["wallet", "عروض الأسعار", "Quotes"],
  ["wallet", "المحفظة", "Wallet"],
  ["factory", "المصانع", "Factories"],
  ["store", "استكشف المتاجر", "Explore stores"],
  ["gear", "إعدادات المتجر", "Store settings"],
];

function unreadSummary(locale: ConversationLocale, total: number) {
  const count = new Intl.NumberFormat(locale).format(total);
  if (locale === "en") return `You have ${count} unread ${total === 1 ? "message" : "messages"}`;
  if (total === 0) return "ليس لديك رسائل غير مقروءة";
  if (total === 1) return "لديك رسالة واحدة غير مقروءة";
  if (total === 2) return "لديك رسالتان غير مقروءتين";
  const lastTwo = total % 100;
  return `لديك ${count} ${lastTwo >= 3 && lastTwo <= 10 ? "رسائل غير مقروءة" : "رسالة غير مقروءة"}`;
}

function isPagedList(view: View | undefined): view is Extract<InvestorView, { kind: "list" }> {
  return view?.kind === "list" && "next" in view;
}

export function Conversations({ area, initialLocale, useInvestorReader = false, syntheticInvestor, cart, noticeCount }: Props) {
  const splitInbox = useInvestorReader || area === "supplier";
  const syntheticInbox = syntheticInvestor || area === "supplier";
  const [locale, setLocale] = useState(initialLocale);
  const [view, setView] = useState<View>({ kind: "checking" });
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>(null);
  const [canceled, setCanceled] = useState(false);
  const [replyStatus, setReplyStatus] = useState<"pending" | "failed" | "simulated">();
  const reply = useRef<AbortController>(null);
  const [inboxList, setInboxList] = useState<Extract<InvestorView, { kind: "list" }>>();
  const [messageSearch, setMessageSearch] = useState<string>();
  const [showListControls, setShowListControls] = useState(false);
  const reader = useRef<{
    read: (request: Request) => Promise<View | undefined>;
    simulateReply?: ReturnType<typeof createConversationReader>["simulateReply"];
  } | null>(null);
  const inboxRead = useRef<(request: InvestorRequest, restoreDetail?: InvestorRequest) => void>(null);
  const inboxListRequest = useRef<Extract<InvestorRequest, { action: "list" }>>(listRequest);
  const [listPending, setListPending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [invalidListSearch, setInvalidListSearch] = useState(false);
  const command = useRef<Request>(listRequest);
  const selected = useRef<HTMLButtonElement | null>(null);
  const listRows = useRef<HTMLUListElement>(null);
  const listScroll = useRef(0);
  const restoreListScroll = useRef(false);
  const phoneThread = useRef<Extract<InvestorRequest, { action: "detail" }> | null>(null);
  const onPhoneThreadEntry = useRef(false);
  const phoneBackPending = useRef(false);
  const [openingPhoneThread, setOpeningPhoneThread] = useState(false);
  const selectedId = useRef<string | null>(null);
  const focusAfterLoad = useRef(false);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const draftButton = useRef<HTMLButtonElement>(null);
  const draftField = useRef<HTMLTextAreaElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const threadSearchField = useRef<HTMLInputElement>(null);
  const threadSearchToggle = useRef<HTMLButtonElement>(null);
  const retryThreadFocus = useRef(false);
  const t = copy[locale];
  const searching = splitInbox && showListControls && view.kind === "checking";
  const invalidSearch = invalidListSearch || view.kind === "invalidSearch";
  const detailWithList = splitInbox && view.kind === "detail" ? inboxList : undefined;
  const renderedList = view.kind === "list" ? view : detailWithList;
  const counts = isPagedList(renderedList) ? renderedList.counts : undefined;
  const messages = view.kind === "detail" ? view.item.messages.filter(message =>
    !messageSearch?.trim() || message.text[locale].toLocaleLowerCase(locale).includes(
      messageSearch.trim().toLocaleLowerCase(locale),
    ),
  ) : [];
  const number = new Intl.NumberFormat(locale);
  const ar = locale === "ar";
  const unavailable = ar ? "هذا الخيار غير متاح هنا." : "This option is unavailable here.";
  const overview = area === "supplier" ? "/supplier/overview" : "/investor/home?lang=" + locale;
  const unread = counts !== undefined ? unreadSummary(locale, counts.messages) :
    syntheticInbox && renderedList
      ? `${t.unreadConversations} (${number.format(renderedList.items.filter(item => item.unread).length)})`
      : undefined;
  const showSiteCounts = view.kind === "list" || view.kind === "detail";
  const openId = view.kind === "detail" ? view.item.id : undefined;
  const canSimulateReply = syntheticInbox &&
    view.kind === "detail" && view.item.canSimulateReply === true;
  const Frame = splitInbox ? "div" : Fragment;

  function clearDraft() {
    reply.current?.abort();
    reply.current = null;
    setDraft(null);
    setCanceled(false);
    setReplyStatus(undefined);
  }

  useEffect(() => {
    command.current = listRequest;
    let activeInboxRead: { request: InvestorRequest; background: boolean; restoreDetail?: InvestorRequest } | undefined;
    let hasInboxList = false;
    let refreshQueued = false;
    const publish = (next: View) => {
      if (splitInbox && next.kind !== "checking") {
        setOpeningPhoneThread(false);
        setLoadingOlder(false);
        setListPending(false);
        setShowListControls(next.kind === "list" || next.kind === "invalidSearch");
        if (isPagedList(next)) {
          setInvalidListSearch(false);
          hasInboxList = true;
          setInboxList(next);
          if (command.current.action === "detail") return;
        }
        if (next.kind === "invalidSearch" && command.current.action === "detail") {
          setInboxList(undefined);
          setInvalidListSearch(true);
          return;
        }
        if (next.kind !== "list" && next.kind !== "detail") {
          hasInboxList = false;
          setInboxList(undefined);
          setInvalidListSearch(false);
          if (next.kind !== "failed") setMessageSearch(undefined);
          if (next.kind === "failed" && activeInboxRead?.background) {
            focusAfterLoad.current ||= !!panel.current?.contains(document.activeElement);
          }
          if (activeInboxRead && !activeInboxRead.restoreDetail) command.current = activeInboxRead.request;
        }
        if (next.kind === "detail" && !next.item.unread) {
          const id = next.item.id;
          setInboxList(previous => {
            const opened = previous?.items.find(item => item.id === id);
            if (!previous || !opened?.unread) return previous;
            const saved = previous.counts && opened.unreadCount !== undefined ? {
              ...previous.counts,
              unread: Math.max(0, previous.counts.unread - 1),
              messages: Math.max(0, previous.counts.messages - opened.unreadCount),
            } : previous.counts;
            return { ...previous, counts: saved, items: previous.items.map(item =>
              item.id === id ? { ...item, unread: false, unreadCount: 0 } : item) };
          });
        }
      }
      if (next.kind === "denied") {
        focusAfterLoad.current ||= !!panel.current?.contains(
          document.activeElement,
        );
        // Retain no thread selection or user input after a scope change.
        command.current = listRequest;
        selectedId.current = null;
        phoneThread.current = null;
        retryThreadFocus.current = false;
        listScroll.current = 0;
        restoreListScroll.current = false;
        inboxListRequest.current = listRequest;
        setQuery("");
        setFilter("all");
      }
      if (next.kind !== "checking" && (next.kind !== "detail" ||
          (area !== "vendor" && next.item.canSimulateReply !== true))) clearDraft();
      setView(next);
    };
    const local = createConversationReader(area, next => {
      const request = activeInboxRead?.request;
      if (syntheticInbox && next.kind === "list" && request?.action === "list") {
        publish({ kind: "list", items: filterConversations(next.items, request.show ?? "all", request.find ?? ""), next: null });
      } else if (syntheticInbox && next.kind === "detail") {
        publish({ ...next, more: false });
      } else {
        publish(next);
      }
    });
    const storedInvestor = splitInbox && !syntheticInbox
      ? createInvestorConversationReader(publish, fetch, true) : undefined;
    const controller = storedInvestor ?? local;
    const requestInbox = async (
      request: InvestorRequest, background = false, restoreDetail?: InvestorRequest,
    ) => {
      const operation = { request, background, restoreDetail };
      activeInboxRead = operation;
      const result = syntheticInbox ? await local.read(request) : await storedInvestor?.read(request, true);
      if (activeInboxRead !== operation) return;
      activeInboxRead = undefined;
      if (restoreDetail && command.current === restoreDetail && result?.kind === "list") {
        void requestInbox(restoreDetail, true);
      } else if (refreshQueued) {
        refreshQueued = false;
        refresh();
      }
    };
    inboxRead.current = splitInbox ? (request, restoreDetail) => {
      void requestInbox(request, false, restoreDetail);
    } : null;
    reader.current = controller;
    const refresh = () => {
      if (document.hidden) return;
      if (splitInbox) {
        if (activeInboxRead && !activeInboxRead.background) {
          refreshQueued = true;
          return;
        }
        const request = command.current;
        void (request.action === "detail" && !hasInboxList
          ? requestInbox(inboxListRequest.current, true, request)
          : requestInbox(request, true));
        return;
      }
      focusAfterLoad.current ||= !!panel.current?.contains(document.activeElement);
      void controller.read(command.current);
    };
    const hide = () => {
      focusAfterLoad.current ||= !!panel.current?.contains(
        document.activeElement,
      );
      // Clear the rendered content before the browser can save a page snapshot.
      flushSync(() => {
        setShowListControls(false);
        if (splitInbox) {
          hasInboxList = false;
          activeInboxRead = undefined;
          refreshQueued = false;
          setInboxList(undefined);
          setInvalidListSearch(false);
          setMessageSearch(undefined);
          setLoadingOlder(false);
          setListPending(false);
          setOpeningPhoneThread(false);
          retryThreadFocus.current = false;
        }
        controller.hide();
      });
    };
    const leaving = () => {
      flushSync(() => {
        clearDraft();
      });
      hide();
    };
    const visibility = () => (document.hidden ? hide() : refresh());
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", restore);
    const interval = window.setInterval(refresh, 60_000);
    refresh();
    return () => {
      reply.current?.abort();
      reply.current = null;
      controller.dispose();
      reader.current = null;
      inboxRead.current = null;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", restore);
      window.clearInterval(interval);
    };
  }, [area, syntheticInbox, splitInbox]);

  useLayoutEffect(() => {
    if (view.kind !== "list" || !restoreListScroll.current) return;
    restoreListScroll.current = false;
    if (listRows.current) listRows.current.scrollTop = listScroll.current;
  }, [view]);

  useEffect(() => {
    if (view.kind === "checking" || !focusAfterLoad.current) return;
    focusAfterLoad.current = false;
    const target = view.kind === "list"
      ? selected.current ?? (splitInbox ? searchField.current : heading.current)
      : view.kind === "detail" && retryThreadFocus.current
        ? threadSearchField.current ?? threadSearchToggle.current ?? heading.current
        : heading.current;
    if (view.kind === "detail") retryThreadFocus.current = false;
    target?.focus(splitInbox && view.kind === "list" ? { preventScroll: true } : undefined);
  }, [view, splitInbox]);

  function read(next: Request, moveFocus = true, keepDetail = false) {
    if (splitInbox) {
      if (next.action === "list") inboxListRequest.current = next;
      retryThreadFocus.current = false;
      setListPending(next.action === "list");
      setLoadingOlder(next.action === "detail" && "before" in next && next.before !== undefined);
    }
    if (!keepDetail) command.current = next;
    focusAfterLoad.current = moveFocus;
    if (next.action === "detail") {
      setShowListControls(false);
      if (next.id !== selectedId.current) setMessageSearch(undefined);
    }
    if (splitInbox) inboxRead.current?.(next);
    else void reader.current?.read(next);
  }

  useEffect(() => {
    if (!splitInbox) return;
    const address = window.location.href;
    const navigatePhoneThread = (event: PopStateEvent) => {
      if (window.location.href !== address) return;
      phoneBackPending.current = false;
      if (event.state?.[phoneThreadKey] === true) {
        onPhoneThreadEntry.current = true;
        const thread = phoneThread.current;
        if (thread && window.matchMedia(phoneLayout).matches) {
          setView({ kind: "checking" });
          setOpeningPhoneThread(true);
          selectedId.current = thread.id;
          read(thread);
        }
      } else if (onPhoneThreadEntry.current) {
        onPhoneThreadEntry.current = false;
        if (phoneThread.current) {
          setView({ kind: "checking" });
          showList();
        }
      }
    };
    window.addEventListener("popstate", navigatePhoneThread);
    return () => window.removeEventListener("popstate", navigatePhoneThread);
  }, [splitInbox]);

  function retry() {
    const request = command.current;
    if (splitInbox && request.action === "detail") {
      focusAfterLoad.current = true;
      retryThreadFocus.current = true;
      inboxRead.current?.(inboxListRequest.current, request);
    } else {
      read(request);
    }
  }

  function returnToList() {
    if (onPhoneThreadEntry.current && window.history.state?.[phoneThreadKey] === true) {
      if (phoneBackPending.current) return;
      phoneBackPending.current = true;
      window.history.back();
      return;
    }
    showList();
  }

  function showList() {
    setOpeningPhoneThread(false);
    setMessageSearch(undefined);
    clearDraft();
    if (splitInbox) restoreListScroll.current = true;
    read(splitInbox ? inboxListRequest.current : listRequest);
  }

  function openThread(id: string) {
    if (selectedId.current !== id) clearDraft();
    const request = { action: "detail", id } as const;
    if (splitInbox) {
      listScroll.current = listRows.current?.scrollTop ?? 0;
      setMessageSearch(undefined);
      if (window.matchMedia(phoneLayout).matches) {
        if (window.history.state?.[phoneThreadKey] !== true) {
          window.history.pushState({ ...window.history.state, [phoneThreadKey]: true }, "");
        }
        onPhoneThreadEntry.current = true;
        phoneThread.current = request;
        setOpeningPhoneThread(true);
      }
    }
    selectedId.current = id;
    read(request);
  }

  function readInboxList(next: Extract<InvestorRequest, { action: "list" }>) {
    listScroll.current = 0;
    if (syntheticInbox && command.current.action === "detail") clearDraft();
    read(next, false, !syntheticInbox && command.current.action === "detail");
  }

  function search(next: string) {
    setQuery(next);
    if (splitInbox) readInboxList({ action: "list", find: next, show: filter });
  }

  function changeFilter(next: ConversationFilter) {
    setFilter(next);
    if (splitInbox) readInboxList({ action: "list", find: query, show: next });
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDraft((value) => updateDraft(value, { action: "review" }));
  }

  async function simulateReply() {
    const simulate = reader.current?.simulateReply;
    if (!simulate || !canSimulateReply || !openId || draft?.phase !== "review" || reply.current) return;
    const operation = new AbortController();
    reply.current = operation;
    setReplyStatus("pending");
    const result = await simulate(openId, draft.text, operation.signal);
    if (reply.current !== operation) return;
    reply.current = null;
    if (result === "denied") {
      clearDraft();
      read({ action: "detail", id: openId });
    } else if (result === "failed") {
      setDraft(updateDraft(draft, { action: "edit" }));
      setReplyStatus("failed");
    } else {
      setDraft(null);
      setReplyStatus("simulated");
    }
  }

  useEffect(() => {
    if (replyStatus === "pending") return;
    if (draft?.phase === "edit") draftField.current?.focus();
    if (draft?.phase === "review") reviewHeading.current?.focus();
    if (canceled || replyStatus === "simulated") draftButton.current?.focus();
  }, [draft?.phase, canceled, replyStatus]);

  return (
    <main
      className={splitInbox ? `${styles.page} ${investorStyles.page}` : styles.page}
      data-area={area}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      {splitInbox && (
        <header className={investorStyles.siteHeader}>
          <p id="conversation-header-unavailable" className={investorStyles.srOnly}>{unavailable}</p>
          <div className={investorStyles.siteTop}>
            <nav aria-label={ar ? "روابط الموقع" : "Site links"}>
              <a href="/?shop=1">{ar ? "مول" : "Mall"}</a>
              <button type="button" disabled title={unavailable} aria-describedby="conversation-header-unavailable">{ar ? "عضويتنا" : "Membership"}</button>
              <a href="/about">{ar ? "من نحن" : "About us"}</a>
              <button type="button" disabled title={unavailable} aria-describedby="conversation-header-unavailable">{ar ? "اتصل بنا" : "Contact us"}</button>
              <button type="button" disabled title={unavailable} aria-describedby="conversation-header-unavailable">{ar ? "أكواد خصم" : "Discount codes"}</button>
            </nav>
            <button type="button" className={investorStyles.language} lang={ar ? "en" : "ar"}
              dir="ltr" aria-label={t.language} onClick={() => setLocale(ar ? "en" : "ar")}>
              <img src="/design/flag.svg" alt="" width="20" height="14" />
              <span>{ar ? "EN" : "العربية"}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          </div>
          <div className={investorStyles.siteBar}>
          <a href="/" aria-label={ar ? "سوقك" : "Souqak"}>
            <img src="/design/logo.svg" alt="" width="112" height="38" />
          </a>
          <form action="/search" className={investorStyles.siteSearch}>
            <button type="button" className={investorStyles.category} disabled title={unavailable}
              aria-describedby="conversation-header-unavailable">
              <ChevronDown size={16} aria-hidden="true" />
              {ar ? "جميع الفئات" : "All categories"}
            </button>
            <button type="submit" className={investorStyles.submitSearch}
              aria-label={ar ? "بحث" : "Search"}><Search aria-hidden="true" size={19} /></button>
            <input type="text" name="q" aria-label={ar ? "البحث في المتجر" : "Search the store"}
              placeholder={ar ? "ابحث عن منتج أو علامة تجارية هنا" : "Search for a product or brand here"} />
          </form>
          <div className={investorStyles.siteActions}>
          {cart ? (
            <a href="/local-cart" aria-label={ar ? "السلة" : "Basket"}>
              <ShoppingCart aria-hidden="true" size={20} />
              {cart.count !== undefined && showSiteCounts && <span>{number.format(cart.count)}</span>}
            </a>
          ) : (
            <button type="button" disabled title={unavailable} aria-label={ar ? "السلة غير متاحة هنا" : "Basket unavailable here"}>
              <ShoppingCart aria-hidden="true" size={20} />
            </button>
          )}
          <button type="button" disabled title={unavailable} aria-label={ar ? "التنبيهات غير متاحة هنا" : "Notifications unavailable here"}>
            <Bell aria-hidden="true" size={20} />
            {noticeCount !== undefined && showSiteCounts && <span>{number.format(noticeCount)}</span>}
          </button>
          <button type="button" disabled title={unavailable} aria-label={ar ? "الحساب غير متاح هنا" : "Account unavailable here"}>
            <CircleUserRound aria-hidden="true" size={28} />
          </button>
          </div>
          </div>
        </header>
      )}
      <Frame {...(splitInbox && { className: investorStyles.workspace })}>
      {area === "supplier" && (
        <div className={investorStyles.supplierRail}>
          <SupplierNavigation lang={locale} current="messages" signedIn={false} catalogHeader localMessages />
        </div>
      )}
      {area === "investor" && splitInbox && (
        <aside className={investorStyles.rail} aria-label={ar ? "لوحة التحكم" : "Dashboard"}>
          <strong>{ar ? "لوحة التحكم" : "Dashboard"}</strong>
          <a href={overview}><House aria-hidden="true" size={18} />{ar ? "الرئيسية" : "Overview"}</a>
          {syntheticInvestor && investorSections.slice(0, 3).map(([icon, arabic, english]) => (
            <div className={investorStyles.unavailablePlace} key={english} aria-disabled="true" aria-describedby="conversation-header-unavailable">
              <MenuIcon name={icon} />{ar ? arabic : english}
            </div>
          ))}
          <a href={"/investor/conversations?lang=" + locale} aria-current="page">
            <MessageSquareText aria-hidden="true" size={20} />{ar ? "الرسائل" : "Messages"}
            {counts !== undefined && <span>{number.format(counts.messages)}</span>}
          </a>
          {syntheticInvestor && investorSections.slice(3).map(([icon, arabic, english]) => (
            <div className={investorStyles.unavailablePlace} key={english} aria-disabled="true" aria-describedby="conversation-header-unavailable">
              <MenuIcon name={icon} />{ar ? arabic : english}
            </div>
          ))}
          {syntheticInvestor && <small className={investorStyles.railHint}>
            {ar ? "تتوفر الرئيسية والرسائل في هذه الجلسة." : "Overview and Messages are available in this session."}
          </small>}
        </aside>
      )}
      <Frame {...(splitInbox && { className: investorStyles.content })}>
      {area === "investor" && splitInbox && (
        <nav className={investorStyles.crumbs} aria-label={ar ? "مسار الصفحة" : "Breadcrumb"}>
          <a href={overview}>{ar ? "لوحة التحكم" : "Dashboard"}</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{ar ? "الدردشات" : "Conversations"}</span>
        </nav>
      )}
      <header className={splitInbox ? investorStyles.pageHeading : styles.header}>
        {splitInbox ? (
          <div>
            <h1>{ar ? "الدردشات" : t.title}</h1>
            {unread && <p>{unread}</p>}
          </div>
        ) : <h1>{t.title}</h1>}
        {!splitInbox && (
          <button type="button" lang={ar ? "en" : "ar"} onClick={() => setLocale(ar ? "en" : "ar")}>
            {t.language}
          </button>
        )}
      </header>
      <section
        className={splitInbox ? investorStyles.panes : styles.panel}
        data-detail={splitInbox && (view.kind === "detail" || openingPhoneThread) ? true : undefined}
        data-list={splitInbox && Boolean(renderedList || invalidSearch || searching) ? true : undefined}
        ref={panel}
        aria-busy={view.kind === "checking" || openingPhoneThread}
      >
        {(renderedList || searching || invalidSearch) && (
          <Frame {...(splitInbox && { className: investorStyles.listCard })}>
            <h2 className={splitInbox ? investorStyles.srOnly : undefined}
              ref={view.kind === "detail" ? undefined : heading} tabIndex={-1}>
              {t.list}
            </h2>
            {splitInbox && (
              <div className={splitInbox ? investorStyles.listSearch : styles.search}>
                <label className={splitInbox ? investorStyles.srOnly : undefined} htmlFor="conversation-search">{t.search}</label>
                {splitInbox && <Search size={18} aria-hidden="true" />}
                <input
                  id="conversation-search"
                  ref={searchField}
                  type="search"
                  autoComplete="off"
                  placeholder={splitInbox ? t.search : undefined}
                  aria-invalid={invalidSearch || undefined}
                  aria-describedby={invalidSearch ? "conversation-search-error" : undefined}
                  maxLength={splitInbox ? 100 : undefined}
                  value={query}
                  onChange={(event) => search(event.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      search("");
                      searchField.current?.focus();
                    }}
                  >
                    {t.clear}
                  </button>
                )}
              </div>
            )}
            <div
              className={splitInbox ? investorStyles.tabs : styles.controls}
              role="group"
              aria-label={t.filters}
            >
              {filters.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => changeFilter(value)}
                >
                  {t[value]}
                  {counts && <span aria-hidden="true">({number.format(counts[value])})</span>}
                </button>
              ))}
            </div>
            {searching ? <p role="status">{t.checking}</p> : renderList()}
            {invalidSearch && (
              <>
                <p id="conversation-search-error" role="status">{t.invalidSearch}</p>
                <button type="button" disabled={listPending} onClick={() => {
                  readInboxList({ action: "list", find: query, show: filter });
                  searchField.current?.focus();
                }}>{t.retry}</button>
              </>
            )}
            {isPagedList(renderedList) && renderedList.next && (
              <button
                type="button"
                disabled={listPending}
                onClick={() => readInboxList({ action: "list", find: query, show: filter, before: renderedList.next ?? undefined })}
              >
                {t.nextPage}
              </button>
            )}
            {splitInbox && renderedList && inboxListRequest.current.before && (
              <button type="button" disabled={listPending} onClick={() => readInboxList({ action: "list", find: query, show: filter })}>{t.firstPage}</button>
            )}
          </Frame>
        )}
        {splitInbox && view.kind === "list" && (
          <div className={investorStyles.idleThread}>
            <p>{ar ? "اختر محادثة لعرض الرسائل." : "Choose a conversation to read its messages."}</p>
          </div>
        )}
        {view.kind === "detail" && (
          <Frame {...(splitInbox && {
            className: investorStyles.thread, role: "region",
            "aria-label": ar ? "المحادثة المفتوحة" : "Open conversation",
          })}>
            <Frame {...(splitInbox && { className: investorStyles.threadHeader })}>
            {!splitInbox && <button type="button" onClick={returnToList}>{t.back}</button>}
            {splitInbox && <span className={investorStyles.avatar} aria-hidden="true">{view.item.counterparty[locale].trim().charAt(0)}</span>}
            <Frame {...(splitInbox && { className: investorStyles.threadName })}>
              <h2 ref={heading} tabIndex={-1}>{view.item.subject[locale]}</h2>
              <p>{view.item.counterparty[locale]}</p>
            </Frame>
            {splitInbox && (
              <div className={investorStyles.threadActions}>
                <button type="button" ref={threadSearchToggle} aria-expanded={messageSearch !== undefined}
                  aria-label={ar ? "بحث في الرسائل المعروضة" : "Search displayed messages"}
                  title={ar ? "بحث في الرسائل المعروضة" : "Search displayed messages"}
                  onClick={() => setMessageSearch(messageSearch === undefined ? "" : undefined)}>
                  <Search size={24} aria-hidden="true" />
                </button>
                {"more" in view && view.more && (
                  <button type="button" aria-label={ar ? "رسائل أقدم" : "Older messages"}
                    title={ar ? "رسائل أقدم" : "Older messages"} onClick={() =>
                      read({ action: "detail", id: view.item.id, before: Number(view.item.messages[0]?.id) })}>
                    <Ellipsis size={20} aria-hidden="true" />
                  </button>
                )}
                {"more" in view && !view.more &&
                  (!("before" in command.current) || command.current.before === undefined) && (
                  <button type="button" disabled title={unavailable}
                    aria-label={ar ? "خيارات المحادثة غير متاحة هنا" : "Conversation options are unavailable here"}>
                    <Ellipsis size={20} aria-hidden="true" />
                  </button>
                )}
                {"before" in command.current && command.current.before !== undefined && (
                  <button type="button" aria-label={ar ? "أحدث الرسائل" : "Latest messages"}
                    title={ar ? "أحدث الرسائل" : "Latest messages"}
                    onClick={() => read({ action: "detail", id: view.item.id })}>
                    <History size={18} aria-hidden="true" />
                  </button>
                )}
                <button type="button" className={investorStyles.back} aria-label={t.back}
                  title={t.back} onClick={returnToList}>
                  <ArrowLeft size={20} aria-hidden="true" /><span>{t.back}</span>
                </button>
                {messageSearch !== undefined && (
                  <input type="search" ref={threadSearchField} aria-label={ar ? "البحث في الرسائل المعروضة" : "Search displayed messages"}
                    value={messageSearch} onChange={event => setMessageSearch(event.target.value)} />
                )}
              </div>
            )}
            </Frame>
            {loadingOlder && <p className={investorStyles.empty} role="status">
              {ar ? "جارٍ تحميل الرسائل الأقدم…" : "Loading older messages…"}
            </p>}
            {messages.length ? (
              <ol className={splitInbox ? `${styles.messages} ${investorStyles.messageLog}` : styles.messages}>
                {messages.map((message) => (
                  <li
                    key={message.id}
                    data-outgoing={splitInbox && message.direction === "outgoing" ? true : undefined}
                    className={
                      message.direction === "outgoing"
                        ? styles.outgoing
                        : undefined
                    }
                  >
                    {splitInbox && (
                      <span className={investorStyles.messageAvatar} aria-hidden="true">
                        {message.direction === "incoming"
                          ? view.item.counterparty[locale].trim().charAt(0)
                          : (ar ? "أنت" : "You").charAt(0)}
                      </span>
                    )}
                    <Frame {...(splitInbox && { className: investorStyles.messageBody })}>
                    <span className={splitInbox ? investorStyles.srOnly : styles.meta}>{t[message.direction]}</span>
                    <p dir="auto">{message.text[locale]}</p>
                    {"at" in message && typeof message.at === "string" && !Number.isNaN(Date.parse(message.at)) && (
                      <time dateTime={message.at}>
                        {new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Riyadh" })
                          .format(new Date(message.at))}
                      </time>
                    )}
                    </Frame>
                  </li>
                ))}
              </ol>
            ) : (
              <p>{messageSearch ? (ar ? "لا توجد رسائل مطابقة." : "No matching messages.") : t.noMessages}</p>
            )}
            {splitInbox && !canSimulateReply && (
              <div className={investorStyles.composer}>
                <input disabled aria-label={ar ? "إرسال الرسائل غير متاح هنا" : "Sending messages is unavailable here"}
                  placeholder={ar ? "إرسال الرسائل غير متاح هنا" : "Sending messages is unavailable here"} />
              </div>
            )}
            {(area === "vendor" || canSimulateReply) && (
              <div className={canSimulateReply ? investorStyles.replyComposer : styles.draft}>
                {!draft && (
                  <button
                    ref={draftButton}
                    className={canSimulateReply ? investorStyles.startDraft : styles.primary}
                    type="button"
                    onClick={() => {
                      setCanceled(false);
                      setReplyStatus(undefined);
                      setDraft(updateDraft(null, { action: "open" }));
                    }}
                  >
                    {canSimulateReply && <FilePenLine size={20} aria-hidden="true" />}
                    {t.draft}
                  </button>
                )}
                {draft?.phase === "edit" && (
                  <form onSubmit={review} autoComplete="off">
                    <label className={canSimulateReply ? investorStyles.srOnly : undefined} htmlFor="conversation-draft">{t.draftText}</label>
                    <p className={canSimulateReply ? investorStyles.srOnly : undefined} id="conversation-draft-note">{t.draftLocal}</p>
                    <textarea
                      id="conversation-draft"
                      aria-describedby="conversation-draft-note"
                      ref={draftField}
                      dir="auto"
                      rows={canSimulateReply ? 1 : 4}
                      placeholder={canSimulateReply ? t.draftText : undefined}
                      maxLength={canSimulateReply ? conversationReplyLimit : undefined}
                      value={draft.text}
                      onChange={(event) =>
                        setDraft(
                          updateDraft(draft, {
                            action: "type",
                            text: event.target.value,
                          }),
                        )
                      }
                    />
                    <div className={styles.controls}>
                      <button
                        className={styles.primary}
                        type="submit"
                        disabled={!draft.text.trim()}
                      >
                        {t.review}
                      </button>
                      <button type="button" onClick={cancelDraft}>
                        {t.cancel}
                      </button>
                    </div>
                  </form>
                )}
                {draft?.phase === "review" && (
                  <>
                    <h3 tabIndex={-1} ref={reviewHeading}>
                      {t.review}
                    </h3>
                    <p className={styles.reviewText} dir="auto">
                      {draft.text}
                    </p>
                    <div className={styles.controls}>
                      {canSimulateReply && (
                        <button className={styles.primary} type="button" onClick={() => void simulateReply()}
                          disabled={replyStatus === "pending"}>
                          {replyStatus === "pending" ? t.simulating : t.simulate}
                        </button>
                      )}
                      <button
                        className={canSimulateReply ? undefined : styles.primary}
                        type="button"
                        disabled={replyStatus === "pending"}
                        onClick={() => {
                          setDraft(updateDraft(draft, { action: "edit" }));
                        }}
                      >
                        {t.edit}
                      </button>
                      <button type="button" onClick={cancelDraft} disabled={replyStatus === "pending"}>
                        {t.cancel}
                      </button>
                    </div>
                  </>
                )}
                <p className={styles.notice} role="status">
                  {canceled ? t.canceled : replyStatus === "simulated" ? t.simulated : null}
                </p>
                {replyStatus === "failed" && <p role="alert">{t.simulationFailed}</p>}
              </div>
            )}
          </Frame>
        )}
        {openingPhoneThread && view.kind !== "detail" && (
          <div className={investorStyles.stateCard}>
            <h2 role="status">{t.checking}</h2>
            <button type="button" onClick={returnToList}>{t.back}</button>
          </div>
        )}
        {!openingPhoneThread && view.kind !== "list" && view.kind !== "detail" && !searching && !invalidSearch && (
          <Frame {...(splitInbox && { className: investorStyles.stateCard })}>
            <h2
              ref={heading}
              tabIndex={-1}
              role={view.kind === "checking" ? "status" : undefined}
            >
              {t[view.kind]}
            </h2>
            {splitInbox && view.kind === "denied" && (
              <a href={overview}>{ar ? "الرئيسية" : "Overview"}</a>
            )}
            {view.kind === "failed" && (
              <button type="button" onClick={retry}>
                {t.retry}
              </button>
            )}
            {(view.kind === "unavailable" || view.kind === "failed") &&
              command.current.action === "detail" && (
                <button type="button" onClick={returnToList}>
                  {t.back}
                </button>
              )}
            {view.kind === "unavailable" &&
              command.current.action === "list" && (
                <button type="button" onClick={returnToList}>
                  {t.retry}
                </button>
              )}
          </Frame>
        )}
      </section>
      </Frame>
      </Frame>
    </main>
  );

  function cancelDraft() {
    setReplyStatus(undefined);
    setDraft(updateDraft(draft, { action: "cancel" }));
    setCanceled(true);
  }

  function renderList() {
    if (!renderedList) return null;
    const items = splitInbox
      ? renderedList.items
      : filterConversations(renderedList.items, filter, area === "investor" ? query : "");
    if (!items.length) {
      const narrowed = splitInbox && (query.trim() || filter !== "all");
      return <p role="status" className={splitInbox ? investorStyles.empty : undefined}>{renderedList.items.length || narrowed ? t.noMatches : t.empty}</p>;
    }
    return (
      <ul ref={splitInbox ? listRows : undefined}
        className={splitInbox ? `${styles.list} ${investorStyles.rows}` : styles.list}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              ref={item.id === selectedId.current ? selected : undefined}
              type="button"
              aria-current={splitInbox && openId === item.id ? "true" : undefined}
              onClick={() => openThread(item.id)}
            >
              {splitInbox && <span className={investorStyles.avatar} aria-hidden="true">{item.counterparty[locale].trim().charAt(0)}</span>}
              <Frame {...(splitInbox && { className: investorStyles.rowText })}>
              <strong>{item.subject[locale]}</strong>
              <span>{item.counterparty[locale]}</span>
              {splitInbox && "preview" in item && typeof item.preview === "string" && item.preview &&
                <span className={investorStyles.preview} dir="auto">{item.preview}</span>}
              </Frame>
              {splitInbox && item.favorite && (
                <span className={investorStyles.favorite}><Star size={14} aria-hidden="true" /><span className={investorStyles.srOnly}>{t.favorite}</span></span>
              )}
              {splitInbox && item.unread && (
                <span className={investorStyles.badge} data-testid="conversation-unread">
                  <span className={investorStyles.srOnly}>{t.unread}</span>
                  {("unreadCount" in item && typeof item.unreadCount === "number")
                    ? number.format(item.unreadCount) : <i className={investorStyles.unreadDot} aria-hidden="true" />}
                </span>
              )}
              {!splitInbox && (item.unread || item.favorite) && (
                <span className={styles.flags}>
                  {item.unread && <span>{t.unread}</span>}
                  {item.favorite && <span>{t.favorite}</span>}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    );
  }
}
