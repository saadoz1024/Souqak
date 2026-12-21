"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight, Boxes, ChevronDown, Clock3, Factory, MapPin, Search, X } from "lucide-react";
import type { DemoPeriod, DemoText } from "../../lib/demo-contract";
import type { FactoryDirectory, FactoryProfile as Profile } from "../../lib/demo-discovery-contract";
import Drawer from "./drawer";
import { SupplierFactoryDirectory, SupplierFactoryProfile } from "./supplier-factory-frames";
import SupplierManufacturingFrames from "./supplier-manufacturing-frames";
import { currentDirectoryResult, selectedFactory, type DirectoryResponse } from "./supplier-request-draft-state";
import styles from "./supplier-explore.module.css";

type Props = {
  lang: "ar" | "en";
  period: DemoPeriod;
  load: () => Promise<FactoryDirectory | null>;
  sourceBacked?: boolean;
};

type Lang = Props["lang"];

const labels = {
  ar: {
    title: "المصانع", intro: "قارن إمكانات التصنيع ومدة الإنتاج والحد الأدنى للطلب.",
    sample: "بيانات توضيحية", search: "ابحث باسم المصنع أو المدينة أو المنتج أو التخصص",
    clear: "مسح البحث", reset: "مسح عوامل التصفية", all: "الكل", count: "المصانع المطابقة",
    city: "المدينة", skills: "التخصصات", products: "المنتجات", lead: "مدة الإنتاج",
    days: "يوم", minimum: "الحد الأدنى للطلب", units: "وحدة",
    open: "عرض تفاصيل المصنع", fastest: "الأسرع إنتاجًا", smallest: "أقل كمية",
    sort: "ترتيب المصانع", loading: "جارٍ تحميل المصانع…", denied: "هذا المحتوى غير متاح.",
    failed: "تعذّر تحميل المصانع.", retry: "إعادة المحاولة", empty: "لا توجد مصانع لعرضها.",
    noMatch: "لا توجد مصانع تطابق البحث وعوامل التصفية.", none: "لا توجد بيانات متاحة.",
  },
  en: {
    title: "Factories", intro: "Compare capabilities, production time and minimum quantities.",
    sample: "Illustrative data", search: "Search by factory, city, product or capability",
    clear: "Clear search", reset: "Clear filters", all: "All", count: "Matching factories",
    city: "City", skills: "Capabilities", products: "Products", lead: "Production time",
    days: "days", minimum: "Minimum quantity", units: "units",
    open: "View factory details", fastest: "Shortest lead time", smallest: "Lowest minimum",
    sort: "Sort factories", loading: "Loading factories…", denied: "This content is unavailable.",
    failed: "Couldn’t load factories.", retry: "Try again", empty: "No factories to display.",
    noMatch: "No factories match this search and these filters.", none: "No information available.",
  },
};

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\u0640\u064b-\u065f]/g, "").trim();
}

function keyOf(label: DemoText) {
  return JSON.stringify([label.ar, label.en]);
}

function Filter({ id, lang, title, values, selected, change }: {
  id: string; lang: Lang; title: string; values: DemoText[];
  selected: string; change: (value: string) => void;
}) {
  const options = new Map(values.map(value => [keyOf(value), value]));
  if (!options.size) return null;
  return (
    <div role="group" aria-label={title} className={styles.filter} data-testid={id}>
      <strong>{title}</strong>
      <button type="button" aria-pressed={!selected} onClick={() => change("")}>{labels[lang].all}</button>
      {Array.from(options, ([key, value]) => (
        <button key={key} type="button" aria-pressed={selected === key}
          onClick={() => change(selected === key ? "" : key)}>{value[lang]}</button>
      ))}
    </div>
  );
}

function Facts({ factory, lang }: { factory: Profile; lang: Lang }) {
  const text = labels[lang];
  const format = new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en");
  const days = lang === "en" && factory.leadDays === 1 ? "day" : text.days;
  const units = lang === "en" && factory.minimumUnits === 1 ? "unit" : text.units;
  return (
    <dl className={styles.facts}>
      <div>
        <dt><Clock3 size={16} aria-hidden="true" />{text.lead}</dt>
        <dd><bdi>{format.format(factory.leadDays)}</bdi> <small>{days}</small></dd>
      </div>
      <div>
        <dt><Boxes size={16} aria-hidden="true" />{text.minimum}</dt>
        <dd><bdi>{format.format(factory.minimumUnits)}</bdi> <small>{units}</small></dd>
      </div>
    </dl>
  );
}

function Skills({ factory, lang }: { factory: Profile; lang: Lang }) {
  return factory.capabilities.length ? (
    <ul className={styles.skills} aria-label={labels[lang].skills}>
      {factory.capabilities.map(skill => (
        <li key={keyOf(skill)} data-testid="factory-skill">{skill[lang]}</li>
      ))}
    </ul>
  ) : <p>{labels[lang].none}</p>;
}

function Directory({ directory, lang, sourceBacked }: { directory: FactoryDirectory | null; lang: Lang; sourceBacked?: boolean }) {
  const text = labels[lang];
  const Arrow = lang === "ar" ? ArrowLeft : ArrowRight;
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const profileHeading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [capability, setCapability] = useState("");
  const [expanded, setExpanded] = useState(false);
  const filterToggle = useRef<HTMLButtonElement>(null);
  const [sort, setSort] = useState<"lead" | "minimum" | null>(null);
  const [selection, setSelection] = useState<{ id: string; view: "profile" | "draft" } | null>(null);
  const draftTrigger = useRef<HTMLButtonElement>(null);
  const returnToDraft = useRef(false);
  const items = directory?.items ?? [];
  const skills = items.flatMap(factory => factory.capabilities);
  const cities = items.map(factory => factory.city);
  const selectedFilters = [
    cities.find(label => keyOf(label) === city)?.[lang],
    skills.find(label => keyOf(label) === capability)?.[lang],
  ].filter(Boolean).join(" · ");
  const needle = normalize(query);
  const matches = items.filter(factory => {
    if (city && city !== keyOf(factory.city)) return false;
    if (capability && !factory.capabilities.some(skill => keyOf(skill) === capability)) return false;
    return !needle || [factory.name, factory.city, ...factory.capabilities, ...factory.products]
      .some(label => normalize(label.ar).includes(needle) || normalize(label.en).includes(needle));
  });
  if (sort === "lead") matches.sort((a, b) => a.leadDays - b.leadDays);
  if (sort === "minimum") matches.sort((a, b) => a.minimumUnits - b.minimumUnits);
  const profile = selectedFactory(directory, selection?.id ?? null);
  const draftOpen = Boolean(profile && selection?.view === "draft");
  const available = directory !== null;

  useLayoutEffect(() => {
    if (!available) {
      trigger.current = null;
      returnToDraft.current = false;
      setSelection(null);
    } else if (selection === null && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [available, selection]);

  useLayoutEffect(() => {
    if (!draftOpen && returnToDraft.current) {
      draftTrigger.current?.focus();
      returnToDraft.current = false;
    }
  }, [draftOpen]);

  function cancelDraft(id: string) {
    returnToDraft.current = true;
    setSelection({ id, view: "profile" });
  }

  useLayoutEffect(() => {
    if (sourceBacked && profile) profileHeading.current?.focus();
  }, [sourceBacked, profile]);

  function openProfile(id: string, button: HTMLButtonElement) {
    trigger.current = button;
    setSelection({ id, view: "profile" });
  }

  function closeFilters() {
    if (!filterToggle.current?.offsetWidth) return;
    setExpanded(false);
    filterToggle.current.focus();
  }

  function reset() {
    setExpanded(false);
    setQuery("");
    setCity("");
    setCapability("");
    setSort(null);
    search.current?.focus();
  }

  if (!available) return null;
  if (!items.length) return <p role="status" className={styles.notice}>{text.empty}</p>;
  return (
    <>
      <div hidden={sourceBacked && Boolean(profile)}>
        <section className={styles.panel} aria-label={text.search}>
          <div className={styles.toolbar}>
            <div className={styles.search}>
              <Search size={19} aria-hidden="true" />
              <input type="search" ref={search} aria-label={text.search}
                placeholder={lang === "ar" ? "ابحث عن مصنع" : "Search factories"}
                value={query} onChange={event => setQuery(event.currentTarget.value)} />
              {query && (
                <button type="button" aria-label={text.clear}
                  onClick={() => { setQuery(""); search.current?.focus(); }}>
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            {(query || city || capability || sort) && (
              <button type="button" className={styles.reset} data-testid="reset-factories" onClick={reset}>
                {text.reset}
              </button>
            )}
          </div>
          <div className={styles.filters} onKeyDown={event => {
            if (event.key === "Escape" && expanded) closeFilters();
          }}>
            <button type="button" ref={filterToggle} data-testid="factory-filter-toggle"
              className={styles.toggle} aria-expanded={expanded} aria-controls="factory-filters"
              onClick={() => setExpanded(value => !value)}>
              <span>{lang === "ar" ? "المدينة والتخصص" : "City and capability"}
                {selectedFilters && <strong>{selectedFilters}</strong>}
              </span>
              <ChevronDown aria-hidden="true" size={18} />
            </button>
            <div id="factory-filters" className={styles.options}>
              <Filter id="factory-cities" title={text.city} lang={lang}
                values={cities} selected={city} change={value => { setCity(value); closeFilters(); }} />
              <Filter id="factory-capabilities" title={text.skills} lang={lang}
                values={skills} selected={capability} change={value => { setCapability(value); closeFilters(); }} />
            </div>
          </div>
        </section>

        <div className={styles.results}>
          <p role="status">{text.count} · <bdi>{matches.length}</bdi></p>
          <div className={styles.sort} role="group" aria-label={text.sort}>
            <button type="button" data-testid="sort-lead" aria-pressed={sort === "lead"}
              onClick={() => setSort(sort === "lead" ? null : "lead")}>{text.fastest}</button>
            <button type="button" data-testid="sort-minimum" aria-pressed={sort === "minimum"}
              onClick={() => setSort(sort === "minimum" ? null : "minimum")}>{text.smallest}</button>
          </div>
        </div>

        {!matches.length && <p className={styles.notice}>{text.noMatch}</p>}
        {sourceBacked ? <SupplierFactoryDirectory lang={lang} factories={matches} onOpen={openProfile} /> : (
        <div className={styles.grid}>
          {matches.map(factory => (
            <article key={factory.id} className={styles.card} data-testid="factory-card" data-days={factory.leadDays}>
              <div className={styles.identity}>
                <span className={styles.mark}><Factory size={24} aria-hidden="true" /></span>
                <div>
                  <h2>{factory.name[lang]}</h2>
                  <p className={styles.city} data-testid="factory-city">
                    <MapPin size={15} aria-hidden="true" />{factory.city[lang]}
                  </p>
                </div>
              </div>
              <Skills factory={factory} lang={lang} />
              <Facts factory={factory} lang={lang} />
              <button type="button" data-testid="factory-open" aria-haspopup="dialog"
                aria-label={text.open + " · " + factory.name[lang]}
                onClick={event => openProfile(factory.id, event.currentTarget)}>
                {text.open}<Arrow size={17} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>
        )}
      </div>

      {profile && (sourceBacked ? (
        <>
          <div hidden={draftOpen}>
            <SupplierFactoryProfile lang={lang} factory={profile} headingRef={profileHeading} onBack={() => setSelection(null)}
              actions={<button type="button" ref={draftTrigger} className={styles.startDraft} data-testid="sup-016-start"
                onClick={() => setSelection({ id: profile.id, view: "draft" })}>
                {lang === "ar" ? "إنشاء طلب تصنيع" : "Create manufacturing request"}
              </button>} />
          </div>
          {draftOpen && <div onKeyDown={event => {
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault();
              cancelDraft(profile.id);
            }
          }}>
            <SupplierManufacturingFrames key={profile.id} lang={lang} factory={profile.name[lang]}
              onCancel={() => cancelDraft(profile.id)} />
          </div>}
        </>
      ) : (
        <Drawer lang={lang} title={profile.name[lang]} onClose={() => setSelection(null)}>
          <div className={styles.detail}>
            <p className={styles.city}><MapPin size={18} aria-hidden="true" />{profile.city[lang]}</p>
            <Facts factory={profile} lang={lang} />
            <h2>{text.skills}</h2>
            <Skills factory={profile} lang={lang} />
            <section data-testid="factory-products">
              <h2>{text.products}</h2>
              {profile.products.length ? (
                <ul className={styles.products}>
                  {profile.products.map(product => (
                    <li key={keyOf(product)}><Boxes size={18} aria-hidden="true" />{product[lang]}</li>
                  ))}
                </ul>
              ) : <p>{text.none}</p>}
            </section>
            <small>{text.sample}</small>
          </div>
        </Drawer>
      ))}
    </>
  );
}

function Explore({ lang, load, sourceBacked }: Props) {
  const [response, setResponse] = useState<DirectoryResponse>();
  const [revision, setRevision] = useState(0);
  const result = currentDirectoryResult(response, load, revision);
  const feedback = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const text = labels[lang];

  useLayoutEffect(() => {
    if (revision > 0 && result !== "loading") (feedback.current ?? title.current)?.focus();
  }, [revision, result]);

  useLayoutEffect(() => {
    // Conceal the old listing and discard any draft before the workspace reopens.
    const returned = () => flushSync(() => setRevision(value => value + 1));
    window.addEventListener("souqak-session-returned", returned);
    return () => window.removeEventListener("souqak-session-returned", returned);
  }, []);
  useLayoutEffect(() => {
    let active = true;
    async function read() {
      await Promise.resolve();
      if (!active) return;
      try {
        const directory = await load();
        if (active) setResponse({ load, revision, value: directory ?? "denied" });
      } catch {
        if (active) setResponse({ load, revision, value: "failed" });
      }
    }
    void read();
    return () => { active = false; };
  }, [load, revision]);

  return (
    <div className={styles.root} data-testid="supplier-explore" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className={styles.heading}>
        <div>
          <h1 ref={title} tabIndex={-1}>{text.title}</h1>
          <p>{text.intro}</p>
        </div>
        <small>{text.sample}</small>
      </div>
      {result === "loading" && <p role="status" className={styles.notice}>{text.loading}</p>}
      {result === "denied" && <p role="alert" ref={feedback} tabIndex={-1} className={styles.notice}>{text.denied}</p>}
      {result === "failed" && (
        <div className={styles.notice}>
          <p role="alert" ref={feedback} tabIndex={-1}>{text.failed}</p>
          <button type="button" onClick={() => setRevision(n => n + 1)}>{text.retry}</button>
        </div>
      )}
      {typeof response?.value === "object" && (
        <Directory directory={typeof result === "object" ? result : null} lang={lang} sourceBacked={sourceBacked} />
      )}
    </div>
  );
}

export default function SupplierExplore(props: Props) {
  // Drop profiles and pending results synchronously when the parent changes period.
  return <Explore key={props.period} {...props} />;
}
