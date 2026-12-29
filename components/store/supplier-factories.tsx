"use client";

import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import type { FactoryProfile } from "../../lib/demo-discovery-contract";
import { SupplierFactoryDirectory, SupplierFactoryProfile } from "../dashboards/supplier-factory-frames";
import styles from "./products.module.css";
import directory from "./supplier-factories.module.css";

const labels = {
  ar: {
    city: "المدينة", capability: "التخصص", sort: "ترتيب المصانع", all: "الكل",
    defaultOrder: "الترتيب الافتراضي", lead: "الأسرع إنتاجًا", minimum: "أقل كمية",
    count: "المصانع المطابقة", empty: "لا توجد مصانع لعرضها.",
    noMatch: "لا توجد مصانع تطابق عوامل التصفية.", reset: "مسح عوامل التصفية",
    estimate: "مدة الإنتاج تقديرية وقد تتغير.",
  },
  en: {
    city: "City", capability: "Capability", sort: "Sort factories", all: "All",
    defaultOrder: "Default order", lead: "Shortest lead time", minimum: "Lowest minimum",
    count: "Matching factories", empty: "No factories to display.",
    noMatch: "No factories match these filters.", reset: "Clear filters",
    estimate: "Production times are estimates and may change.",
  },
};

const keyOf = ({ ar, en }: Text) => JSON.stringify([ar, en]);

function options(values: Text[], lang: Locale) {
  return Array.from(new Map(values.map(value => [keyOf(value), value[lang]])));
}

function FactoryPicker({ title, value, onChange, choices, inputRef }: {
  title: string; value: string; onChange: (value: string) => void; choices: [string, string][];
  inputRef?: React.Ref<HTMLSelectElement>;
}) {
  return (
    <label className={directory.field}>
      <span>{title}</span>
      <span className={styles.pick}>
        <select ref={inputRef} aria-label={title} value={value} onChange={event => onChange(event.currentTarget.value)}>
          {choices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}

export function SupplierFactories({ lang, title, factories }: {
  lang: Locale; title: string; factories: FactoryProfile[];
}) {
  const text = labels[lang];
  const [city, setCity] = useState("");
  const [capability, setCapability] = useState("");
  const [sort, setSort] = useState("");
  const [opened, setOpened] = useState("");
  const cityInput = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const profile = factories.find(factory => factory.id === opened);
  const shown = factories.filter(factory => (!city || keyOf(factory.city) === city) &&
    (!capability || factory.capabilities.some(skill => keyOf(skill) === capability)));
  // Stable sorting keeps the database's profile ID order for ties.
  if (sort === "leadDays" || sort === "minimumUnits") shown.sort((a, b) => a[sort] - b[sort]);

  useLayoutEffect(() => {
    if (profile) heading.current?.focus();
    else if (trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [profile]);

  function reset() {
    setCity("");
    setCapability("");
    setSort("");
    cityInput.current?.focus();
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-testid="supplier-factories">
      <div className={styles.head}><h1>{title}</h1></div>
      {factories.length > 0 && <p className={directory.estimate}>{text.estimate}</p>}
      <div hidden={Boolean(profile)}>
        {factories.length > 0 ? <>
          <div className={styles.filters}>
            <div className={`${styles.row} ${directory.controls}`}>
              <FactoryPicker title={text.city} value={city} onChange={setCity} inputRef={cityInput}
                choices={[["", text.all], ...options(factories.map(factory => factory.city), lang)]} />
              <FactoryPicker title={text.capability} value={capability} onChange={setCapability}
                choices={[["", text.all], ...options(factories.flatMap(factory => factory.capabilities), lang)]} />
              <FactoryPicker title={text.sort} value={sort} onChange={setSort}
                choices={[["", text.defaultOrder], ["leadDays", text.lead], ["minimumUnits", text.minimum]]} />
              {(city || capability || sort) && <div className={`${styles.add} ${directory.reset}`}><button type="button" onClick={reset}>{text.reset}</button></div>}
            </div>
          </div>
          <p role="status">{shown.length ? <>{text.count} <bdi>{shown.length}</bdi></> : text.noMatch}</p>
          <SupplierFactoryDirectory lang={lang} factories={shown} onOpen={(id, button) => {
            trigger.current = button;
            setOpened(id);
          }} />
        </> : <p role="status">{text.empty}</p>}
      </div>
      {profile && <SupplierFactoryProfile lang={lang} factory={profile} headingRef={heading} onBack={() => setOpened("")} />}
    </div>
  );
}
