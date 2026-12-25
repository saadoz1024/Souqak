"use client";
import { ChevronLeft, ChevronRight, CircleCheck, EllipsisVertical, KeyRound, ListFilter, Power, PowerOff, RotateCcw, Search, ShieldCheck, SquarePen, Trash2, UserPlus, UserX, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { pageNumbers } from "../../lib/search-results";
import { areas, differences, keyFor, givable, levelOf, levelsFor, levelWords, mergeRights, readPerson, readPhone, roleWords, saveTeam, showPhone, states, stateWords, teamAddress, teamRefusalWords, teamSizes, withdraw, withLevel,
  type PersonChange, type Role, type TeamAddress, type TeamList, type TeamPerson, type TeamRefusal } from "../../lib/vendor-team";
import { Choice } from "../choice";
import { Step } from "./products";
import { openQuestion } from "./question";
import shared from "./products.module.css";
import css from "./staff.module.css";

const tones = { active: shared.on, inactive: shared.off, invited: shared.wait };
const empty = { name: "", email: "", phone: "", role: "", status: "" };
type Form = typeof empty;
type Errors = Partial<Record<keyof Form, string>>;
const never = () => () => {};

/** The people of a store and their permissions. */
export function Staff({ lang, owner, store, storeName, address, list, severalOwners, now }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: { ar: string; en: string };
  address: TeamAddress;
  list: TeamList;
  /** Then the database lets nobody withdraw: `money.withdraw_closed`. */
  severalOwners: boolean;
  /** The server's time, so that "2 hours ago" is the same in both drawings of the page. */
  now: number;
}) {
  const router = useRouter();
  /** False until the scripts are here. Before that a press or a typed word would be lost, so nothing can be used yet. */
  const live = useSyncExternalStore(never, () => true, () => false);
  const [waiting, start] = useTransition();
  const [words, setWords] = useState(address.search);
  const sent = useRef(address.search), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [filter, setFilter] = useState(!!address.status);
  const [form, setForm] = useState<Form>(empty), [errors, setErrors] = useState<Errors>({});
  const [editing, setEditing] = useState<TeamPerson | null>(null);
  /** People as they were just saved here. The list from the server comes a moment later, and a second change on its old
   *  revision would be refused, as if somebody else had been first. */
  const [mine, setMine] = useState<TeamPerson[]>([]);
  /** On a phone the form is closed until it is asked for. */
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false), busy = useRef(false);
  const [message, setMessage] = useState<{ text: string; changes?: string[]; signIn?: boolean } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [asked, setAsked] = useState<TeamPerson | null>(null), [rights, setRights] = useState<string[]>([]), [trouble, setTrouble] = useState("");
  const tried = useRef<ReturnType<typeof keyFor> | null>(null), removal = useRef<HTMLDialogElement>(null), permission = useRef<HTMLDialogElement>(null);
  const formBox = useRef<HTMLFormElement>(null), top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { counts, total, page, size, may, ownerOnly } = list, pages = Math.max(1, Math.ceil(total / size));
  const people = list.people.map(one => mine.find(({ id, revision }) => id === one.id && Number(revision) > Number(one.revision)) ?? one);
  const view = address.view === "permissions" ? "permissions" : "people";

  useEffect(() => {
    if (address.search !== sent.current) { sent.current = address.search; setWords(address.search); }
  }, [address.search]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!menu) return;
    const away = (event: Event) => { if (!(event.target as Element).closest?.("[data-menu]")) setMenu(null); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      document.querySelector<HTMLElement>(`[data-menu="${menu}"] > button`)?.focus();
      setMenu(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); document.removeEventListener("keydown", key); };
  }, [menu]);

  function go(change: Partial<TeamAddress>, replace = false) {
    clearTimeout(timer.current);
    const next = { ...address, search: words.trim(), page: "1", ...change };
    sent.current = next.search;
    start(() => router[replace ? "replace" : "push"](teamAddress(store, next, { page: next.page }), { scroll: false }));
  }
  function type(value: string) {
    setWords(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ search: value.trim() }, true), 400);
  }
  const link = (n: number) => ({ href: teamAddress(store, address, { page: String(n) }), scroll: false });

  const say = (refusal: TeamRefusal, changes: string[] = []) => setMessage({ text: teamRefusalWords(refusal, lang), changes, signIn: refusal === "signed_out" });
  const set = (name: keyof Form, value: string) => {
    setForm(old => ({ ...old, [name]: value }));
    setErrors(({ [name]: _gone, ...rest }) => rest);
  };
  function reset() { setForm(empty); setErrors({}); setEditing(null); setShown(false); tried.current = null; }
  function edit(person: TeamPerson) {
    setMenu(null);
    setEditing(person);
    setErrors({});
    setForm({ name: person.name, email: person.email ?? "", phone: person.phone ? showPhone(person.phone) : "", role: person.role, status: person.status });
    setShown(true);
    requestAnimationFrame(() => {
      formBox.current?.scrollIntoView({ block: "nearest" });
      formBox.current?.querySelector<HTMLInputElement>("#person-name")?.focus({ preventScroll: true });
    });
  }

  const nameOf = (person: TeamPerson) => person.name || t("بدون اسم", "No name");
  /** One change at a time. `fresh` is the person as they are now, when what the screen shows may be old. */
  async function save(change: Parameters<typeof saveTeam>[2], person?: TeamPerson): Promise<Awaited<ReturnType<typeof saveTeam>> & { fresh?: TeamPerson } | null> {
    if (busy.current) return null;
    busy.current = true;
    setSaving(true);
    setMessage(null);
    let saved: Awaited<ReturnType<typeof saveTeam>> & { fresh?: TeamPerson } = await saveTeam(owner, store, change, person?.id);
    if (person && (saved.refusal === "stale" || saved.refusal === "unconfirmed")) {
      const now = await readPerson(owner, store, person.id);
      if (now === null) saved = "action" in change && change.action === "remove" ? { person: null } : { refusal: "missing" };
      else if (now !== "unknown") saved = { ...saved, fresh: now };
    }
    busy.current = false;
    setSaving(false);
    // The row, and the form when it shows the same person, go on from what was just saved here, not from before.
    const now = saved.refusal ? null : saved.person;
    if (now) {
      setMine(old => [now, ...old.filter(({ id }) => id !== now.id)]);
      setEditing(old => old?.id === now.id ? now : old);
    }
    // After "stale" and "missing" the list on the screen is old too.
    if (!saved.refusal || ["stale", "missing", "unconfirmed"].includes(saved.refusal)) start(() => router.refresh());
    return saved;
  }

  async function submit() {
    const name = form.name.trim(), email = form.email.trim(), phone = form.phone.trim() ? readPhone(form.phone) : "";
    const found: Errors = {
      ...(!name && { name: t("اكتب الاسم الكامل.", "Enter the full name.") }),
      ...(!editing && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && { email: t("اكتب بريدًا صحيحًا مثل name@example.com.", "Enter a correct email, such as name@example.com.") }),
      ...(phone === null && { phone: t("اكتب رقم جوال من 10 أرقام يبدأ بـ 05.", "Enter a mobile number with 10 digits that starts with 05.") }),
      ...(!form.role && { role: t("اختر الدور الوظيفي.", "Choose the job role.") }),
      ...(!editing && !form.status && { status: t("اختر الحالة.", "Choose the status.") }),
    };
    setErrors(found);
    const wrong = (Object.keys(empty) as (keyof Form)[]).find(field => found[field]);
    if (wrong) return void document.getElementById("person-" + wrong)?.focus();
    const role = form.role as Role, more = phone ? { phone } : {};
    // The same key again gives the same person, never a second one.
    let sending: Parameters<typeof saveTeam>[2];
    if (editing) sending = { action: "edit", revision: editing.revision, name, role, ...more };
    else {
      const person = { name, email, role, status: form.status as "active" | "inactive", ...more };
      if (!busy.current) tried.current = keyFor(tried.current, person);
      sending = { key: tried.current!.key, ...person };
    }
    const saved = await save(sending, editing ?? undefined);
    if (!saved) return;
    const { fresh } = saved;
    // The answer was lost on the way: it is stored as it stands here, and nothing else has changed.
    const stored = !!editing && !!fresh && fresh.name === name && fresh.role === role && (fresh.phone ?? "") === phone && fresh.status === editing.status
      && (role !== editing.role || !differences({ ...editing, name, phone: fresh.phone }, fresh, lang).length);
    if (saved.refusal && !stored) {
      if (saved.refusal === "missing") reset();
      if (saved.refusal === "reused") tried.current = null;
      if (editing && fresh) {
        // The next press changes the person as they are now. What was typed here stays, the rest follows.
        const old = { name: editing.name, phone: editing.phone ? showPhone(editing.phone) : "", role: editing.role };
        const now = { name: fresh.name, phone: fresh.phone ? showPhone(fresh.phone) : "", role: fresh.role };
        setForm(typed => ({ ...typed, ...Object.fromEntries((["name", "phone", "role"] as const).filter(field => typed[field] === old[field]).map(field => [field, now[field]])) }));
        setEditing(fresh);
        return say(saved.refusal, differences(editing, fresh, lang));
      }
      const fields = saved.refusal === "taken" ? { email: teamRefusalWords("taken", lang) }
        : Object.fromEntries(Object.keys(saved.fields ?? {}).filter(field => field in empty).map(field => [field, t("راجع هذا الحقل.", "Check this field.")]));
      setErrors(fields);
      if (saved.refusal !== "taken") say(saved.refusal);
      return void document.getElementById("person-" + Object.keys(fields)[0])?.focus();
    }
    setMessage({ text: editing ? t(`حُفظت بيانات ${name}.`, `Saved: ${name}.`)
      : t(`أُضيف ${name} بانتظار الانضمام. لم تُرسل أي رسالة.`, `${name} is added as invited. No message was sent.`) });
    reset();
    top.current?.focus({ preventScroll: true });
  }

  async function act(person: TeamPerson, action: "start" | "stop" | "renew") {
    setMenu(null);
    document.querySelector<HTMLElement>(`[data-menu="${person.id}"] > button`)?.focus();
    const saved = await save({ action, revision: person.revision }, person);
    if (saved?.refusal) return say(saved.refusal);
    if (!saved) return;
    // They leave a list of one status, and the button with the keyboard's place goes with them.
    if (address.status && action !== "renew") top.current?.focus({ preventScroll: true });
    setMessage({ text: action === "renew" ? t(`جُدّدت دعوة ${nameOf(person)}. لم تُرسل أي رسالة.`, `${nameOf(person)}'s invitation is renewed. No message was sent.`) : action === "stop" ? t(`أُوقف حساب ${nameOf(person)}.`, `${nameOf(person)}'s account is stopped.`) : t(`فُعّل حساب ${nameOf(person)}.`, `${nameOf(person)}'s account is active.`) });
  }
  async function remove(person: TeamPerson) {
    removal.current?.close();
    const saved = await save({ action: "remove", revision: person.revision }, person);
    if (saved?.refusal) return say(saved.refusal);
    if (!saved) return;
    if (editing?.id === person.id) reset();
    setMessage({ text: t(`أُزيل ${nameOf(person)} من المتجر.`, `${nameOf(person)} is removed from the store.`) });
    top.current?.focus({ preventScroll: true });
  }
  async function saveRights() {
    if (!asked) return;
    if (!rights.length) return setTrouble(t("اختر صلاحية واحدة على الأقل، أو أوقف الحساب.", "Choose at least one permission, or stop the account."));
    const saved = await save({ action: "rights", revision: asked.revision, permissions: rights } satisfies PersonChange & { revision: string }, asked);
    if (!saved) return;
    const { fresh } = saved, stored = !!fresh && rights.length === fresh.permissions.length && rights.every(name => fresh.permissions.includes(name))
      && !differences({ ...asked, permissions: fresh.permissions }, fresh, lang).length;
    if (saved.refusal === "missing") { permission.current?.close(); return say("missing"); }
    if (saved.refusal && !stored) {
      if (fresh) { setRights(mergeRights(asked.permissions, rights, givable(fresh.permissions, ownerOnly), ownerOnly)); setAsked(fresh); }
      return setTrouble([teamRefusalWords(saved.refusal, lang), ...(fresh ? differences(asked, fresh, lang) : [])].join(" · "));
    }
    permission.current?.close();
    setMessage({ text: t(`حُفظت صلاحيات ${nameOf(asked)}.`, `Permissions saved: ${nameOf(asked)}.`) });
  }
  function ask(person: TeamPerson, dialog: React.RefObject<HTMLDialogElement | null>) {
    setMenu(null);
    setAsked(person);
    setRights(givable(person.permissions, ownerOnly));
    setTrouble("");
    // The keyboard goes back here when the question closes.
    document.querySelector<HTMLElement>(`[data-menu="${person.id}"] > button`)?.focus();
    if (dialog === removal) openQuestion(dialog.current!);
    else dialog.current!.showModal();
  }

  const figures = [
    { key: "all", Icon: Users, tone: "", label: t("إجمالي الموظفين", "All staff"), value: counts.all, note: counts.invited ? t(`منهم ${counts.invited} بانتظار الانضمام`, `${counts.invited} of them invited`) : "" },
    { key: "active", Icon: CircleCheck, tone: shared.green, label: t("حسابات نشطة", "Active accounts"), value: counts.active, note: "" },
    { key: "inactive", Icon: UserX, tone: shared.yellow, label: t("حسابات غير نشطة", "Accounts not active"), value: counts.inactive, note: "" },
    { key: "custom", Icon: ShieldCheck, tone: "", label: t("صلاحيات مخصصة", "Own permissions"), value: counts.custom, note: t("تختلف عن صلاحيات الدور", "Differ from the job role") },
  ];
  const ago = (at: string | null) => {
    if (!at) return t("لم يدخل بعد", "Not yet");
    const minutes = Math.max(1, Math.round((now - Date.parse(at)) / 60_000));
    const [n, unit] = minutes < 60 ? [minutes, "minute"] as const : minutes < 1440 ? [Math.round(minutes / 60), "hour"] as const : minutes < 43_200 ? [Math.round(minutes / 1440), "day"] as const : [Math.round(minutes / 43_200), "month"] as const;
    return new Intl.RelativeTimeFormat(lang === "ar" ? "ar-u-nu-latn" : "en", { numeric: "always" }).format(-n, unit);
  };
  const filtered = !!(address.search || address.role || address.status);
  const field = (name: keyof Form) => ({ id: "person-" + name, disabled: !live, value: form[name], "aria-invalid": !!errors[name] || undefined, "aria-describedby": errors[name] ? "error-" + name : undefined });
  const error = (name: keyof Form) => errors[name] && <p className={css.error} id={"error-" + name}>{errors[name]}</p>;

  return (
    <div className={shared.page + " " + css.page}>
      <nav className={css.trail} aria-label={t("مكانك", "You are here")}>
        <Link href={teamAddress(store, address, { view: "", search: "", role: "", status: "" })}>{t("الموظفين واليوزرات", "Staff and users")}</Link>
        {lang === "ar" ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        <span aria-current="page">{view === "people" ? t("الموظفين", "Staff") : t("الصلاحيات", "Permissions")}</span>
      </nav>
      <div className={css.head}>
        <span className={css.headIcon}><Users size={24} strokeWidth={1.5} aria-hidden="true" /></span>
        <div><h1 ref={top} tabIndex={-1}>{t("الموظفين واليوزرات", "Staff and users")}</h1>
          <p><bdi>{storeName[lang]}</bdi> · {t("إدارة حسابات الموظفين والصلاحيات", "Manage staff accounts and permissions")}</p></div>
      </div>
      <nav className={css.tabs} aria-label={t("أقسام الصفحة", "Parts of this page")}>
        {([["", t("الموظفين", "Staff")], ["permissions", t("الصلاحيات", "Permissions")]] as const).map(([key, label]) =>
          <Link key={key} href={teamAddress(store, address, { view: key })} scroll={false} aria-current={address.view === key ? "page" : undefined}>{label}</Link>)}
      </nav>

      {view === "permissions" ? <section aria-label={t("صلاحيات الأدوار", "Permissions of the roles")}>
        <p className={css.lead}>{t("هذا ما يفتحه كل دور عند إضافة شخص جديد. لتغيير صلاحيات شخص واحد افتح قائمة المزيد بجانب اسمه.", "This is what each role opens for a new person. To change one person's permissions, open the More menu beside their name.")}</p>
        {ownerOnly.includes(withdraw) && <p className={css.only}><ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" />{severalOwners
          ? t("سُجّل لهذا المتجر أكثر من مالك، لذلك لا يمكن لأحد سحب الأموال حتى تحدد سوقك المالك.", "This store has several owners on record, so nobody can withdraw money until Souqak settles who the owner is.")
          : t("سحب الأموال لمالك المتجر وحده.", "Only the store's owner can withdraw money.")}</p>}
        <ul className={css.roles}>
          {list.roles.map(({ key, permissions }) => (
            <li key={key}><h2>{t(...roleWords[key])}</h2>
              <dl>{areas.map(area => { const level = levelOf(area, permissions); return <div key={area.key} data-level={level}><dt>{area[lang]}</dt><dd>{t(...levelWords[level])}</dd></div>; })}</dl></li>
          ))}
        </ul>
      </section> : <>
        <ul className={css.figures}>
          {figures.map(({ key, Icon, tone, label, value, note }) => (
            <li key={key} className={tone}><span className={shared.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <span><span>{label}</span><b><bdi>{value.toLocaleString("en-US")}</bdi></b>{note && <small>{note}</small>}</span></li>
          ))}
        </ul>
        {may.invite && !shown && <button type="button" className={css.main + " " + css.open} disabled={!live} onClick={() => { setShown(true); requestAnimationFrame(() => document.getElementById("person-name")?.focus()); }}>
          <UserPlus size={20} strokeWidth={1.5} aria-hidden="true" />{t("إضافة موظف", "Add a person")}</button>}

        <div className={css.columns}>
          <section className={waiting ? css.panel + " " + css.waiting : css.panel} aria-label={t("قائمة الموظفين", "Staff list")} aria-busy={waiting}>
            <form role="search" className={css.bar} onSubmit={event => { event.preventDefault(); go({}, true); }}>
              <button type="button" className={css.filter} disabled={!live} aria-expanded={filter} aria-controls="status-filter" onClick={() => setFilter(!filter)}><ListFilter size={16} aria-hidden="true" />{t("تصفية", "Filter")}</button>
              <Choice className={css.choice} disabled={!live} aria-label={t("الدور الوظيفي", "Job role")} value={address.role} onChange={event => go({ role: event.target.value })}>
                <option value="">{t("جميع الأدوار", "All roles")}</option>
                {list.roles.map(({ key }) => <option key={key} value={key}>{t(...roleWords[key])}</option>)}
              </Choice>
              <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
                <input type="search" disabled={!live} value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)} aria-label={t("ابحث بالاسم أو البريد أو الهاتف", "Search by name, email or phone")} placeholder={t("ابحث عن موظف...", "Search staff...")} /></label>
              <div className={css.statuses} id="status-filter" hidden={!filter} role="group" aria-label={t("الحالة", "Status")}>
                {(["", ...states] as const).map(state => <button key={state} type="button" disabled={!live} aria-pressed={address.status === state} onClick={() => go({ status: state })}>{state ? t(...stateWords[state]) : t("كل الحالات", "Every status")}</button>)}
              </div>
            </form>

            {people.length ? <table className={css.list} role="table" aria-label={t("الموظفين", "Staff")}>
              <thead role="rowgroup"><tr role="row">
                {[t("الموظف", "Person"), t("الدور الوظيفي", "Job role"), t("البريد الإلكتروني", "Email"), t("رقم الهاتف", "Phone"), t("الحالة", "Status"), t("آخر تسجيل دخول", "Last sign-in"), t("الإجراءات", "Actions")]
                  .map(head => <th key={head} role="columnheader" scope="col">{head}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {people.map(person => {
                  const fixed = person.me ? t("هذا حسابك: لا يمكنك إيقافه أو تغيير صلاحياته بنفسك.", "This is your account: you cannot stop it or change its permissions yourself.")
                    : person.owner ? t("لا يمكن إيقاف حساب مالك المتجر.", "The account of the store's owner cannot be stopped.") : "";
                  return (
                    <tr role="row" key={person.id} data-now={editing?.id === person.id || undefined}>
                      <td role="cell"><span className={css.who}><span className={css.face} aria-hidden="true">{[...nameOf(person)][0]}</span>
                        <span>{person.name ? <bdi>{person.name}</bdi> : <span className={css.none}>{nameOf(person)}</span>}{person.me && <small>{t("أنت", "You")}</small>}</span></span></td>
                      <td role="cell" data-l={t("الدور الوظيفي", "Job role")}><span>{t(...roleWords[person.role])}{person.custom && <small>{t("صلاحيات مخصصة", "Own permissions")}</small>}</span></td>
                      <td role="cell" data-l={t("البريد الإلكتروني", "Email")}>{person.email ? <bdi className={css.mail} title={person.email}>{person.email}</bdi> : <span className={css.none}>{t("غير مسجّل", "Not recorded")}</span>}</td>
                      <td role="cell" data-l={t("رقم الهاتف", "Phone")}>{person.phone ? <bdi>{showPhone(person.phone)}</bdi> : <span className={css.none}>{t("لا يوجد", "None")}</span>}</td>
                      <td role="cell" data-l={t("الحالة", "Status")}><span className={css.pill + " " + tones[person.expired ? "inactive" : person.status]}>{person.expired ? t("انتهت الدعوة", "Invitation expired") : t(...stateWords[person.status])}</span></td>
                      <td role="cell" data-l={t("آخر تسجيل دخول", "Last sign-in")}><span>{ago(person.lastSignInAt)}</span></td>
                      <td role="cell"><span className={css.acts}>
                        <button type="button" className={shared.act} disabled={!live || !may.manage || person.owner || person.me} aria-disabled={saving || undefined} aria-label={t("تعديل: ", "Edit: ") + nameOf(person)} onClick={() => saving || edit(person)}><SquarePen size={18} strokeWidth={1.5} aria-hidden="true" /></button>
                        <span className={css.more} data-menu={person.id}>
                          <button type="button" className={shared.act} disabled={!live || !(may.manage || may.invite && person.expired)} aria-disabled={saving || undefined} aria-expanded={menu === person.id} aria-controls={menu === person.id ? "menu-" + person.id : undefined} aria-label={t("المزيد: ", "More: ") + nameOf(person)} onClick={() => saving || setMenu(menu === person.id ? null : person.id)}><EllipsisVertical size={18} strokeWidth={1.5} aria-hidden="true" /></button>
                          {menu === person.id && <span className={css.menu} id={"menu-" + person.id}>
                            {fixed ? <span className={css.why}>{fixed}</span> : <>
                              {may.manage && <button type="button" onClick={() => ask(person, permission)}><KeyRound size={18} strokeWidth={1.5} aria-hidden="true" />{t("تغيير الصلاحيات", "Change permissions")}</button>}
                              {may.manage && person.status === "active" && <button type="button" onClick={() => void act(person, "stop")}><PowerOff size={18} strokeWidth={1.5} aria-hidden="true" />{t("إيقاف الحساب", "Stop the account")}</button>}
                              {may.manage && person.status === "inactive" && <button type="button" onClick={() => void act(person, "start")}><Power size={18} strokeWidth={1.5} aria-hidden="true" />{t("تفعيل الحساب", "Activate the account")}</button>}
                              {may.invite && person.expired && <button type="button" onClick={() => void act(person, "renew")}><RotateCcw size={18} strokeWidth={1.5} aria-hidden="true" />{t("تجديد الدعوة", "Renew the invitation")}</button>}
                              {may.manage && <button type="button" className={css.bad} onClick={() => ask(person, removal)}><Trash2 size={18} strokeWidth={1.5} aria-hidden="true" />{person.status === "invited" ? t("إلغاء الدعوة", "Cancel the invitation") : t("إزالة من المتجر", "Remove from the store")}</button>}
                            </>}
                          </span>}
                        </span></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table> : <div className={css.empty}><p>{filtered ? t("لا يوجد موظف يطابق البحث أو التصفية.", "Nobody matches the search or the filter.") : t("لا يوجد موظفون في متجرك بعد.", "Your store has no staff yet.")}</p>
              {filtered && <button type="button" disabled={!live} onClick={() => { setWords(""); go({ search: "", role: "", status: "" }); }}>{t("إزالة التصفية", "Clear the filter")}</button>}</div>}

            <div className={css.pager}>
              <label className={css.size}>{t("عرض", "Show")}<Choice className={css.choice} disabled={!live} aria-label={t("عدد الموظفين في الصفحة", "People on a page")} value={address.size} onChange={event => go({ size: event.target.value })}>{teamSizes.map(n => <option key={n}>{n}</option>)}</Choice></label>
              {pages > 1 && <nav aria-label={t("الصفحات", "Pages")}>
                <Step to={page - 1} pages={pages} link={link}>{lang === "ar" ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}<span className="spoken">{t("السابق", "Previous")}</span></Step>
                {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">...</span> : <Link key={n} className={shared.num} {...link(n)} aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</Link>)}
                <Step to={page + 1} pages={pages} link={link}><span className="spoken">{t("التالي", "Next")}</span>{lang === "ar" ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</Step>
              </nav>}
              <p role="status">{total ? t(`عرض ${(page - 1) * size + 1} - ${(page - 1) * size + people.length} من ${total} موظف`, `Showing ${(page - 1) * size + 1} - ${(page - 1) * size + people.length} of ${total}`) : t("0 موظف", "0 people")}</p>
            </div>
          </section>

          {(may.invite || editing) && <form ref={formBox} className={css.form} data-shown={shown || undefined} noValidate aria-labelledby="form-title" onSubmit={event => { event.preventDefault(); void submit(); }}>
            <h2 id="form-title"><span className={css.headIcon}>{editing ? <SquarePen size={20} strokeWidth={1.5} aria-hidden="true" /> : <UserPlus size={20} strokeWidth={1.5} aria-hidden="true" />}</span>{editing ? t("تعديل بيانات الموظف", "Edit this person") : t("إضافة موظف جديد", "Add a new person")}</h2>
            <div className={css.field}><label htmlFor="person-name">{t("الاسم الكامل", "Full name")}</label>
              <input {...field("name")} maxLength={100} autoComplete="off" placeholder={t("أدخل الاسم الكامل", "Enter the full name")} onChange={event => set("name", event.target.value)} />{error("name")}</div>
            <div className={css.field}><label htmlFor="person-email">{t("البريد الإلكتروني", "Email")}</label>
              <input {...field("email")} type="email" dir="ltr" maxLength={254} autoComplete="off" readOnly={!!editing} placeholder={editing ? t("غير مسجّل", "Not recorded") : "example@email.com"} onChange={event => set("email", event.target.value)} />{error("email")}
              {editing && <p className={css.hint}>{t("لا يمكن تغيير البريد. أزل الشخص ثم أضفه بالبريد الجديد.", "The email cannot be changed. Remove the person, then add them with the new one.")}</p>}</div>
            <div className={css.field}><label htmlFor="person-phone">{t("رقم الهاتف (اختياري)", "Phone (optional)")}</label>
              <input {...field("phone")} type="tel" dir="ltr" maxLength={20} autoComplete="off" placeholder="05xxxxxxxx" onChange={event => set("phone", event.target.value)} />{error("phone")}</div>
            <div className={css.field}><label htmlFor="person-role">{t("الدور الوظيفي", "Job role")}</label>
              <Choice {...field("role")} className={css.choice} onChange={event => set("role", event.target.value)}><option value="" disabled>{t("اختر الدور", "Choose the role")}</option>
                {list.roles.map(({ key }) => <option key={key} value={key}>{t(...roleWords[key])}</option>)}</Choice>{error("role")}
              {editing?.custom && form.role !== editing.role && <p className={css.hint}>{t("تغيير الدور يلغي الصلاحيات المخصصة لهذا الشخص.", "Changing the role replaces this person's own permissions.")}</p>}</div>
            {!editing && <div className={css.field}><label htmlFor="person-status">{t("الحالة", "Status")}</label>
              <Choice {...field("status")} className={css.choice} onChange={event => set("status", event.target.value)}><option value="" disabled>{t("اختر الحالة", "Choose the status")}</option>
                {(["active", "inactive"] as const).map(state => <option key={state} value={state}>{t(...stateWords[state])}</option>)}</Choice>{error("status")}</div>}
            <button type="submit" className={css.main} disabled={!live} aria-disabled={saving || undefined}>{saving ? t("جارٍ الحفظ...", "Saving...") : editing ? t("حفظ التعديلات", "Save changes") : t("إضافة موظف", "Add a person")}</button>
            {(editing || shown) && <button type="button" className={css.second} data-cancel={!editing || undefined} onClick={reset}>{t("إلغاء", "Cancel")}</button>}
            {!editing && <p className={css.hint}>{t("سوقك لا يرسل رسالة دعوة بعد، فأخبر الشخص بنفسك. تنتهي الدعوة بعد 14 يومًا.", "Souqak does not send an invitation message yet, so tell the person yourself. The invitation ends after 14 days.")}</p>}
          </form>}
        </div>
      </>}

      <div className={shared.messageBox} role="status">
        {message && <div className={shared.message}><ul><li>{message.text}</li>{message.changes?.map(one => <li key={one}>{one}</li>)}</ul>
          {message.signIn && <a className={shared.again} href={"/sign-in?next=" + encodeURIComponent(teamAddress(store, address, { page: address.page })) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>}
          <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { setMessage(null); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>}
      </div>

      <dialog ref={removal} className={shared.ask} aria-labelledby="remove-title" aria-describedby="remove-text">
        <div className={shared.askIcon}><Trash2 size={52} aria-hidden="true" /></div>
        <h2 id="remove-title">{asked?.status === "invited" ? t("إلغاء هذه الدعوة؟", "Cancel this invitation?") : t("إزالة هذا الشخص من المتجر؟", "Remove this person from the store?")}</h2>
        <p id="remove-text"><bdi>{asked && nameOf(asked)}</bdi><br />{t("لن يتمكن من فتح لوحة المتجر بعد الآن. يمكنك إضافته من جديد لاحقًا.", "They can no longer open the store's dashboard. You can add them again later.")}</p>
        <button type="button" className={shared.askYes} onClick={() => asked && void remove(asked)}>{asked?.status === "invited" ? t("إلغاء الدعوة", "Cancel the invitation") : t("إزالة", "Remove")}</button>
        <button type="button" className={shared.askNo} data-safe onClick={() => removal.current?.close()}>{t("لا، احتفظ به", "No, keep them")}</button>
      </dialog>

      <dialog ref={permission} className={css.rights} aria-labelledby="rights-title">
        <h2 id="rights-title">{t("صلاحيات ", "Permissions: ")}<bdi>{asked && nameOf(asked)}</bdi></h2>
        <p>{asked && t(`الدور: ${roleWords[asked.role][0]}. ما تغيّره هنا يخص هذا الشخص وحده.`, `Role: ${roleWords[asked.role][1]}. What you change here is for this person only.`)}</p>
        <div className={css.areas}>
          {areas.map(area => { const level = levelOf(area, rights); return (
            <fieldset key={area.key}><legend>{area[lang]}</legend>
              {levelsFor(area, ownerOnly).map(one => <label key={one}><input type="radio" name={"area-" + area.key} checked={level === one} onChange={() => { setRights(withLevel(area, rights, one, ownerOnly)); setTrouble(""); }} /><span>{t(...levelWords[one])}</span></label>)}
            </fieldset>); })}
        </div>
        {trouble && <p className={css.error} role="alert">{trouble}</p>}
        <div className={css.answers}><button type="button" className={css.main} aria-disabled={saving || undefined} onClick={() => void saveRights()}>{saving ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الصلاحيات", "Save permissions")}</button>
          <button type="button" className={css.second} onClick={() => permission.current?.close()}>{t("إلغاء", "Cancel")}</button></div>
      </dialog>
    </div>
  );
}

/** In place of a vendor page that cannot be shown. */
export function StaffNotice({ lang, kind, title }: { lang: Locale; kind: "closed" | "denied" | "failed"; title: { ar: string; en: string } }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{title[lang]}</h1></div>
      <div className={shared.notice}>
        <p role={kind === "failed" ? "alert" : undefined}>{kind === "failed" ? t("تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now.")
          : kind === "denied" ? t("ليست لديك صلاحية لرؤية هذه الصفحة. اطلبها من مالك المتجر.", "You do not have the right to see this page. Ask the store's owner for it.")
            : t("هذه الصفحة غير متاحة بعد.", "This page is not available yet.")}</p>
        {kind === "failed" ? <a href="">{t("حاول مرة أخرى", "Try again")}</a> : <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** While the list is on its way. The boxes stand where the figures, the table and the form will be. */
export function StaffLoading({ lang, title }: { lang: Locale; title: { ar: string; en: string } }) {
  return (
    <div className={shared.page + " " + css.page}>
      <div className={css.head}><span className={css.headIcon}><Users size={24} strokeWidth={1.5} aria-hidden="true" /></span><h1>{title[lang]}</h1></div>
      <p className="spoken" role="status">{lang === "ar" ? "جارٍ التحميل" : "Loading"}</p>
      <div className={css.bones} aria-hidden="true"><i /><i /><i /><i /></div>
      <div className={css.columns} aria-hidden="true"><i className={css.bone} /><i className={css.bone + " " + css.boneForm} /></div>
    </div>
  );
}
