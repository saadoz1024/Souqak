import type { Locale, Text } from "../../lib/catalog";
import { isApproved, stepStates, type Start, type StepState } from "../../lib/vendor-start";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import { OpenStore } from "./open-store";
import css from "./vendor-start.module.css";

const documentsPage = "/vendor/documents";
type Say = (ar: string, en: string) => string;
const say = (lang: Locale): Say => (ar, en) => lang === "ar" ? ar : en;

const Label = ({ kind = "", children }: { kind?: "" | "good" | "care" | "bad" | "now"; children: React.ReactNode }) =>
  <span className={css.label + (kind && " " + css[kind])}>{children}</span>;

function left(count: number, t: Say) {
  if (!count) return t("اكتملت كل الخطوات.", "All steps are done.");
  return t(count === 1 ? "بقيت خطوة واحدة قبل افتتاح متجرك." : count === 2 ? "بقيت خطوتان قبل افتتاح متجرك." : `بقيت ${count} خطوات قبل افتتاح متجرك.`,
    count === 1 ? "1 step is left before your store opens." : `${count} steps are left before your store opens.`);
}

type Row = {
  title: string; text: string;
  mark: "done" | "now" | "wait" | "lock" | "bad" | "number";
  label?: React.ReactNode; href?: string | null;
};

/** Six rows, always the same ones. A row is a link only when its page exists and this vendor may use it now. */
function rowsOf(start: Start, t: Say): Row[] {
  const next = <Label kind="now">{t("الخطوة التالية", "Next step")}</Label>;
  const done = <Label kind="good">{t("تمت", "Done")}</Label>;
  const later = <Label>{t("غير متاح بعد", "Not available yet")}</Label>;
  const { phase } = start, approved = isApproved(start);

  const first: Row = { title: t("حسابك واسم متجرك", "Your account and store name"),
    ...(start.registered ? { text: t("أكملتها عند التسجيل.", "You finished this when you registered."), mark: "done", label: done }
      : { text: t("أكمل بياناتك واسم متجرك.", "Finish your details and your store's name."), mark: "now", label: next }) };
  const papers: Row = { title: t("موافقة سوقك على مستنداتك", "Souqak approves your documents"), ...(({
    draft: { text: t("أرسل المستندات المطلوبة لنشاطك.", "Send the documents your business needs."),
      ...(start.registered ? { mark: "now", label: next, href: documentsPage } : { mark: "number" }) },
    checking: { text: t("أرسلتها. ننتظر نتيجة المراجعة.", "Sent. The result of the check is not out yet."), mark: "wait", label: <Label kind="care">{t("قيد المراجعة", "In review")}</Label> },
    correction: { text: t("مستنداتك تحتاج إلى تصحيح.", "Your documents need a correction."), mark: "now", label: <Label kind="care">{t("تحتاج إلى تصحيح", "Needs a correction")}</Label>, href: documentsPage },
    refused: { text: t("لم توافق سوقك على طلبك.", "Souqak did not approve your application."), mark: "bad", label: <Label kind="bad">{t("لم تتم الموافقة", "Not approved")}</Label> },
    approved: { text: t("وافقت سوقك على مستنداتك.", "Souqak approved your documents."), mark: "done", label: <Label kind="good">{t("تمت الموافقة", "Approved")}</Label> },
  } satisfies Record<Start["phase"], Omit<Row, "title">>) as Record<Start["phase"], Omit<Row, "title">>)[phase] };

  // Only the first step that is still open is the next one.
  let given = false;
  const ofStore = (title: string, text: string, state: StepState, href: string | null): Row => {
    if (!approved) return { title, text: t("تُفتح بعد أن توافق سوقك على مستنداتك.", "Opens after Souqak approves your documents."), mark: "lock", label: <Label>{t("مقفلة", "Locked")}</Label> };
    if (state === "done") return { title, text, mark: "done", label: done, href };
    if (!href) return { title, text, mark: "number", label: later };
    if (state === "unknown") return { title, text: t("لا نستطيع معرفة حالتها الآن.", "We cannot tell how this stands just now."), mark: "number", href };
    const now = !given;
    given = true;
    return { title, text, mark: now ? "now" : "number", label: now ? next : undefined, href };
  };
  const at = "?store=" + start.store, plan = start.plan.state, planPage = "/vendor/plan" + (approved ? at : "");
  // Shoppers see only what is published.
  const drafts = start.product === "open" && !!start.products;
  return [first, papers,
    ofStore(t("ابنِ موقعك", "Build your website"), start.site.state === "done" ? t("موقعك منشور.", "Your website is published.")
      : start.site.drafted ? t("بدأت به، ولم تنشره بعد.", "You started it. It is not published yet.") : t("ابدأ من قالب جاهز.", "Start from a ready template."), start.site.state, "/vendor/site" + at),
    ofStore(drafts ? t("انشر أول منتج", "Publish your first product") : t("أضف أول منتج", "Add your first product"),
      drafts ? t("لديك منتج لم يُنشر بعد.", "You have a product that is not published yet.") : t("صورة واسم وسعر وكمية.", "A picture, a name, a price and the stock."), start.product, "/vendor/products" + at),
    // It has no page yet.
    ofStore(t("جهّز الشحن", "Set up shipping"), t("اختر شركة شحن والمناطق التي توصل إليها.", "Choose a shipping company and the areas you deliver to."), start.shipping, null),
    // The plan can be chosen before the approval too. It starts with it. After a refusal there is nothing to choose for.
    approved ? ofStore(t("اختر باقتك", "Choose your plan"), plan === "done" ? start.plan.name?.[t("ar", "en") as Locale] ?? "" : t("قبل افتتاح متجرك.", "Before you open your store."), plan, plan === "unknown" ? null : planPage)
      : { title: t("اختر باقتك", "Choose your plan"), text: plan === "done" ? start.plan.name?.[t("ar", "en") as Locale] ?? "" : t("في أي وقت قبل افتتاح متجرك.", "At any time before you open your store."),
        ...(plan === "done" ? { mark: "done", label: done } : { mark: "number" }), href: phase === "refused" ? null : planPage },
  ];
}

const marks = { done: "check", wait: "clock", lock: "lock", bad: "info" } as const satisfies Record<string, MenuIconName>;

/** `demo` are the registering pages of a local review server, null in the real app. `art` are the drawings, null where this server has none. */
export function VendorStart({ lang, start, demo, art }: {
  lang: Locale; start: Start; demo: string | null; art: { setup: string | null; store: string | null };
}) {
  const t = say(lang), { phase } = start;
  const states = stepStates(start), done = states.filter(state => state === "done").length;
  const rows = rowsOf(start, t);
  return (
    <div className={css.page}>
      <div className={css.head}>
        <h1>{t("أهلًا بك في لوحة متجرك", "Welcome to your store's dashboard")}</h1>
        <p>{start.opening?.open ? t("متجرك مفتوح للمتسوقين.", "Your store is open to shoppers.") : phase === "refused" ? t("لا يُفتح متجرك قبل أن توافق سوقك على طلبك.", "Your store cannot open before Souqak approves your application.") : left(rows.length - done, t)}</p>
      </div>
      {start.ownCorrection && <a className={css.own} href={documentsPage}><MenuIcon name="info" /><span>{t("طلبك لمتجر آخر يحتاج إلى تصحيح.", "Your application for another store needs a correction.")}</span><MenuIcon name="next" className={css.turn} /></a>}
      <div className={css.two}>
        <div className={css.stack}>
          <Lead lang={lang} start={start} demo={demo} art={art} />
          <section className={css.card + " " + css.box} aria-labelledby="steps">
            <div className={css.boxHead}><h2 id="steps">{t("خطوات الافتتاح", "Steps before opening")}</h2><span>{t(`تمت ${done} من ${rows.length}`, `${done} of ${rows.length} done`)}</span></div>
            <div className={css.bar} aria-hidden="true"><i style={{ inlineSize: `${done / rows.length * 100}%` }} /></div>
            <ol className={css.steps}>
              {rows.map(({ title, text, mark, label, href }, n) => {
                const inside = <>
                  <span className={css.dot + " " + css[mark]} aria-hidden="true">{mark in marks ? <MenuIcon name={marks[mark as keyof typeof marks]} size={16} width={1.5} /> : n + 1}</span>
                  <span className={css.words}><b>{title}</b><span>{text}</span></span>{label}
                  {href && <MenuIcon name="next" className={css.turn} />}
                </>;
                return <li key={n}>{href ? <a className={css.row} href={href}>{inside}</a> : <div className={css.row}>{inside}</div>}</li>;
              })}
            </ol>
          </section>
        </div>
        <aside className={css.stack} aria-label={t("متجرك", "Your store")}>
          <section className={css.card + " " + css.shop}>
            <span className={css.mark} aria-hidden="true"><MenuIcon name="store" size={36} /></span>
            <h2><bdi>{start.name?.[lang] ?? t("متجرك", "Your store")}</bdi></h2>
            {start.opening?.open ? <Label kind="good">{t("مفتوح", "Open")}</Label> : (start.opening || phase !== "approved") && <Label>{t("لم يُفتح بعد", "Not open yet")}</Label>}
            <dl>
              <div><dt>{t("رابط المتجر", "Store link")}</dt><dd><bdi>{start.link ?? t("لم تختره بعد", "Not chosen yet")}</bdi></dd></div>
              <div><dt>{t("المنتجات", "Products")}</dt><dd>{start.products ?? t("لا تظهر لك", "Not shown to you")}</dd></div>
              <div><dt>{t("الباقة", "Plan")}</dt><dd>{start.plan.name?.[lang] ?? (start.plan.state === "unknown" ? t("لا تظهر لك", "Not shown to you") : t("لم تُختر بعد", "Not chosen yet"))}</dd></div>
            </dl>
            {!start.opening?.open && (start.opening?.may && !start.opening.missing.length ? <OpenStore lang={lang} store={start.store!} account={start.opening.account} /> : <>
              <button type="button" className={css.button + " " + css.edge + " " + css.wide} disabled aria-describedby="why">{t("افتح المتجر", "Open the store")}</button>
              <p className={css.why} id="why">{start.opening?.missing.length || phase !== "approved" ? t("يصبح متاحًا عند إتمام الخطوات الست.", "Available when all six steps are done.")
                : start.opening ? t("لا يفتحه إلا من لديه الإذن. اطلبه من مالك المتجر.", "Only someone with permission can open it. Ask the owner of the store.")
                  : t("لا نستطيع معرفة ما ينقص متجرك الآن.", "We cannot tell what your store still needs just now.")}</p></>)}
          </section>
          <section className={css.card + " " + css.box}>
            <h2>{t("الطلبات والمبيعات", "Orders and sales")}</h2>
            <p className={css.grey}>{start.opening?.open ? t("غير متاحة هنا بعد.", "Not available here yet.") : t("تظهر هنا بعد افتتاح متجرك.", "They appear here after your store opens.")}</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** The large card: the one thing to do now. */
function Lead({ lang, start, demo, art }: { lang: Locale; start: Start; demo: string | null; art: { setup: string | null; store: string | null } }) {
  const t = say(lang);
  const card = (title: string, body: React.ReactNode, action: React.ReactNode, picture: React.ReactNode) =>
    <section className={css.card + " " + css.lead + (picture ? "" : " " + css.alone)}><div><h2>{title}</h2>{body}{action}</div>{picture}</section>;
  const go = (words: string, href: string) => <a className={css.button + " " + css.main} href={href}>{words}<MenuIcon name="arrow" className={css.turn} /></a>;
  const send = (words: string) => go(words, documentsPage);
  /** The registering pages exist only as a demo. Until they are real, the button says so and leads nowhere. */
  const register = (words: string) => demo ? go(words, demo) : <>
    <button type="button" className={css.button + " " + css.main} disabled aria-describedby="not-yet">{words}<MenuIcon name="arrow" className={css.turn} /></button>
    <p className={css.why} id="not-yet">{t("صفحة إكمال التسجيل قيد الإعداد.", "The page for finishing your registration is being prepared.")}</p></>;
  const drawing = (src: string | null) => src && <figure><img className={css.art} src={src} alt="" width="250" height="190" /></figure>;
  const reason = (kind: string, without: string) => <p className={css.reason + " " + kind}><MenuIcon name="info" /><span dir="auto">{start.reason ?? without}</span></p>;

  switch (start.phase) {
    case "draft": return start.registered
      ? card(t("أرسل مستنداتك", "Send your documents"), <p>{t("تراجع سوقك مستنداتك أولًا. بعد الموافقة تبني موقعك وتضيف منتجاتك.", "Souqak checks your documents first. After approval you build your website and add your products.")}</p>,
        send(t("أرسل مستنداتك", "Send your documents")), drawing(art.setup))
      : card(t("أكمل التسجيل", "Finish registering"), <p>{t("أكمل بياناتك واسم متجرك، ثم أرسل مستنداتك.", "Finish your details and your store's name, then send your documents.")}</p>,
        register(t("أكمل التسجيل", "Finish registering")), drawing(art.setup));
    case "checking": return card(t("سوقك تراجع مستنداتك", "Souqak is checking your documents"),
      <p>{t("وصلتنا مستنداتك. لا تحتاج إلى فعل شيء الآن، وستظهر النتيجة هنا.", "We have your documents. You do not need to do anything now. The result appears here.")}</p>,
      <Label kind="care">{t("قيد المراجعة", "In review")}</Label>, drawing(art.setup));
    case "correction": return card(t("مستنداتك تحتاج إلى تصحيح", "Your documents need a correction"),
      reason(css.care, t("راجع مستنداتك وأرسلها من جديد.", "Check your documents and send them again.")), send(t("صحّح مستنداتك", "Correct your documents")), drawing(art.store));
    case "refused": return card(t("لم توافق سوقك على طلبك", "Souqak did not approve your application"),
      reason(css.bad, t("لم يُكتب سبب.", "No reason was given.")), send(t("قدّم طلبًا جديدًا", "Apply again")), drawing(art.store));
  }
  const at = "?store=" + start.store;
  if (start.site.state === "open") return card(t("ابنِ موقعك", "Build your website"),
    <p>{start.site.drafted ? t("بدأت بموقعك. أكمله، ثم انشره.", "You started your website. Finish it, then publish it.")
      : t("تمت الموافقة على مستنداتك. اختر قالبًا، ثم ضع صورك وكلماتك وألوانك.", "Your documents are approved. Choose a template, then add your pictures, words and colours.")}</p>,
    go(start.site.drafted ? t("أكمل موقعك", "Continue your website") : t("ابنِ موقعك", "Build your website"), "/vendor/site" + at), <Example lang={lang} />);
  if (start.product === "open") return card(start.products ? t("انشر أول منتج", "Publish your first product") : t("أضف أول منتج", "Add your first product"),
    <p>{start.products ? t("لديك منتج لم يُنشر بعد. المتسوقون يرون المنتجات المنشورة فقط.", "You have a product that is not published yet. Shoppers see only published products.") : t("صورة واسم وسعر وكمية.", "A picture, a name, a price and the stock.")}</p>,
    go(t("افتح المنتجات", "Open Products"), "/vendor/products" + at), drawing(art.store));
  if (start.plan.state === "open") return card(t("اختر باقتك", "Choose your plan"), <p>{t("تحتاج إلى باقة قبل افتتاح متجرك.", "You need a plan before you open your store.")}</p>,
    go(t("اختر باقتك", "Choose your plan"), "/vendor/plan" + at), drawing(art.store));
  if (start.opening && !start.opening.open && start.opening.may && !start.opening.missing.length) return card(t("متجرك جاهز للافتتاح", "Your store is ready to open"),
    <p>{t("أتممت كل الخطوات. افتح متجرك ليراه المتسوقون.", "Every step is done. Open your store so that shoppers see it.")}</p>, null, drawing(art.store));
  return card(t("لا شيء مطلوب منك الآن", "Nothing to do right now"), <p>{t("تجد كل خطوة وحالتها في القائمة أدناه.", "Every step and how it stands is in the list below.")}</p>, null, drawing(art.store));
}

/** A small picture of a finished store. */
function Example({ lang }: { lang: Locale }) {
  const t = say(lang);
  return (
    <figure>
      <div className={css.example} aria-hidden="true">
        <div className={css.exampleHead}><b>{t("بيت الكرسي", "Chair House")}</b><span>{t("الرئيسية", "Home")}</span><span>{t("الكراسي", "Chairs")}</span></div>
        <div className={css.exampleBanner}><div><p>{t("راحة تبدأ", "Comfort")}<br />{t("من هنا", "starts here")}</p><i>{t("تسوق الآن", "Shop now")}</i></div><img src="/design/chair.webp" alt="" /></div>
        <div className={css.exampleRow}><img src="/design/chair.webp" alt="" /><img className={css.full} src="/design/living.webp" alt="" /><img src="/design/chair.webp" alt="" /><img className={css.full} src="/design/home.webp" alt="" /></div>
      </div>
      <figcaption>{t("مثال على متجر", "An example of a store")}</figcaption>
    </figure>
  );
}

const Head = ({ lang }: { lang: Locale }) => <div className={css.head}><h1>{say(lang)("أهلًا بك في لوحة متجرك", "Welcome to your store's dashboard")}</h1></div>;

/** Every reason why there is nothing to show, and the choice between several stores. */
export function StartNotice({ lang, kind, stores = [], register }: {
  lang: Locale; kind: "closed" | "failed" | "denied" | "none" | "shut" | "choose"; stores?: { id: string; name: Text }[]; register: string | null;
}) {
  const t = say(lang);
  const [icon, title, text] = ({
    closed: ["info", t("لوحة المتجر غير متاحة هنا بعد", "The dashboard is not available here yet"), ""],
    failed: ["info", t("تعذّر تحميل لوحة متجرك", "Your dashboard did not load"), t("تحقق من اتصالك بالإنترنت، ثم حاول مرة أخرى.", "Check your internet connection, then try again.")],
    denied: ["lock", t("ليس لديك إذن لرؤية هذه الصفحة", "You do not have permission for this page"), t("اطلب الإذن من مالك المتجر.", "Ask the owner of the store for permission.")],
    none: ["store", t("لا يوجد متجر لهذا الحساب", "This account has no store"), t("سجّل كتاجر لتبني متجرك، أو ادخل بالحساب الذي سجّلت به متجرك.", "Register as a vendor to build your store, or sign in with the account you registered it with.")],
    shut: ["store", t("متجرك مغلق حاليًا", "Your store is closed at the moment"), t("لا يمكن تغيير شيء فيه الآن.", "Nothing in it can be changed now.")],
    choose: ["store", t("اختر المتجر", "Choose the store"), ""],
  } as const)[kind];
  return (
    <div className={css.page}>
      <Head lang={lang} />
      <section className={css.card + " " + css.say} role={kind === "failed" ? "alert" : undefined}>
        <span className={css.round} aria-hidden="true"><MenuIcon name={icon} size={24} /></span>
        <h2>{title}</h2>{text && <p>{text}</p>}
        <div>
          {kind === "choose" ? stores.map(({ id, name }) => <a className={css.button + " " + css.edge} key={id} href={"/vendor/start?store=" + id}><bdi>{name[lang]}</bdi></a>)
            : kind === "failed" ? <a className={css.button + " " + css.main} href="">{t("حاول مرة أخرى", "Try again")}</a>
              : kind === "none" && register ? <a className={css.button + " " + css.main} href={register}>{t("سجّل كتاجر", "Register as a vendor")}</a>
                : <a className={css.button + " " + css.edge} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
        </div>
      </section>
    </div>
  );
}

/** Grey blocks in the shape of the page, while the server reads. */
export function StartLoading({ lang }: { lang: Locale }) {
  const bone = (blockSize: number, inlineSize: string) => <i className={css.bone} style={{ blockSize, inlineSize }} />;
  return (
    <div className={css.page}>
      <Head lang={lang} />
      <p className="spoken" role="status">{say(lang)("جارٍ التحميل", "Loading")}</p>
      <div className={css.two} aria-hidden="true">
        <div className={css.stack}>
          <div className={css.card + " " + css.lead}><div className={css.stack}>{bone(24, "50%")}{bone(16, "100%")}{bone(16, "70%")}{bone(48, "150px")}</div>{bone(190, "100%")}</div>
          <div className={css.card + " " + css.box}>{bone(20, "30%")}{[1, 2, 3, 4, 5, 6].map(n => <div className={css.row} key={n}>{bone(32, "32px")}<span className={css.words}>{bone(14, "40%")}{bone(12, "65%")}</span></div>)}</div>
        </div>
        <div className={css.card + " " + css.box + " " + css.stack}>{bone(80, "80px")}{bone(20, "50%")}{bone(16, "100%")}{bone(16, "100%")}{bone(16, "100%")}{bone(48, "100%")}</div>
      </div>
    </div>
  );
}

/** The page for documents when there is nothing to send. "sent" is the approved V009. */
export function DocumentsNotice({ lang, kind }: { lang: Locale; kind: "closed" | "failed" | "denied" | "sent" | "unfinished" }) {
  if (kind !== "sent" && kind !== "unfinished") return <StartNotice lang={lang} kind={kind} register={null} />;
  const t = say(lang), sent = kind === "sent";
  return (
    <div className={css.page}>
      <section className={css.card + " " + css.say}>
        <span className={css.round} aria-hidden="true"><MenuIcon name={sent ? "check" : "info"} size={24} /></span>
        <h1>{sent ? t("تم إرسال طلبك", "Your request has been sent") : t("أكمل التسجيل أولًا", "Finish registering first")}</h1>
        <p>{sent ? t("جارٍ مراجعة طلبك. تظهر النتيجة في الصفحة الرئيسية للوحة متجرك.", "We are reviewing your request. The result appears on the Home page of your dashboard.")
          : t("بياناتك أو اسم متجرك غير مكتملة. ترسل المستندات بعد ذلك.", "Your details or your store's name are not complete. You send the documents after that.")}</p>
        <div><a className={css.button + " " + css.main} href="/vendor/start">{t("العودة إلى الرئيسية", "Back to Home")}</a></div>
      </section>
    </div>
  );
}
