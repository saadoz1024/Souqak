"use client";

import {
  Bell,
  ChevronDown,
  CircleDollarSign,
  Factory,
  FilePlus2,
  House,
  LogOut,
  Package,
  Search,
  Settings,
  Shapes,
  ShoppingBag,
  ShoppingCart,
  UserCircle,
  Users,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Choice } from "../../../../components/choice";
import { copy } from "./copy";
import styles from "./fixture.module.css";

type Lang = keyof typeof copy;

const navIcons = [
  House,
  Package,
  ShoppingBag,
  Users,
  CircleDollarSign,
  Factory,
  Package,
];
const endIcons = [Users, Wallet, ShoppingBag, LogOut, Settings];

export function CategoryForm({ lang }: { lang: Lang }) {
  const t = copy[lang];
  const dir = lang === "ar" ? "rtl" : "ltr";
  const [catalogOpen, setCatalogOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState("");
  // The shared Choice reads its value before a button-driven form reset lands,
  // so remount it to show the placeholder again.
  const [resets, setResets] = useState(0);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  return (
    <div className={styles.page} dir={dir} lang={lang}>
      <a className={styles.skip} href="#content">
        {t.skip}
      </a>
      <header className={styles.header}>
        <div className={styles.utility}>
          <ul className={styles.utilityLinks}>
            {t.links.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
          <a
            className={styles.language}
            href={lang === "ar" ? "?lang=en" : "?lang=ar"}
            dir="ltr"
            title={t.languageLabel}
          >

            {t.language}
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className={styles.bar}>
          <strong className={styles.logo}>{lang === "ar" ? "سوقك" : "Souqak"}</strong>
          <div className={styles.search}>
            <span className={styles.searchCategory}>
              {t.allCategories}
              <ChevronDown size={16} aria-hidden="true" />
            </span>
            <Search size={20} aria-hidden="true" />
            <input
              type="search"
              aria-label={t.search}
              placeholder={t.search}
              disabled
            />
          </div>
          <div className={styles.account}>
            <span className={styles.tile} role="img" aria-label={t.cart}>
              <ShoppingCart size={20} aria-hidden="true" />
              <i aria-hidden="true">0</i>
            </span>
            <span
              className={styles.tile}
              role="img"
              aria-label={t.notifications}
            >
              <Bell size={20} aria-hidden="true" />
              <i aria-hidden="true">0</i>
            </span>
            <span className={styles.tile}>
              <UserCircle size={30} role="img" aria-label={t.profile} />
            </span>
          </div>
        </div>
      </header>

      <div className={styles.layout}>
        <aside className={styles.rail}>
          <button
            type="button"
            className={styles.railToggle}
            aria-expanded={menuOpen}
            aria-controls="vendor-sections"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.dashboard}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          <p className={styles.railTitle}>{t.dashboard}</p>
          {/* Destinations are protected and unmounted, so they are plain text. */}
          <ul id="vendor-sections" className={styles.nav} data-open={menuOpen}>
            {t.nav.map((label, i) => {
              const Icon = navIcons[i];
              return (
                <li key={label} className={styles.item}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                  {i === 1 && <b className={styles.count}>8</b>}
                </li>
              );
            })}
            <li>
              <button
                type="button"
                className={styles.group}
                aria-expanded={catalogOpen}
                aria-controls="catalog-links"
                onClick={() => setCatalogOpen(!catalogOpen)}
              >
                <Shapes size={18} aria-hidden="true" />
                <span>{t.catalog}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
              <ul
                id="catalog-links"
                className={styles.sub}
                hidden={!catalogOpen}
              >
                {t.catalogLinks.map((label, i) => (
                  <li key={label} data-current={i === 0}>
                    {label}
                  </li>
                ))}
              </ul>
            </li>
            {t.navEnd.map((label, i) => {
              const Icon = endIcons[i];
              return (
                <li key={label} className={styles.item} data-exit={i === 3}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{label}</span>
                </li>
              );
            })}
          </ul>
        </aside>

        <main id="content" className={styles.main} tabIndex={-1}>
          <div className={styles.heading}>
            <div>
              <h1>{t.title}</h1>
              <nav aria-label={t.breadcrumb}>
                <ol className={styles.crumbs}>
                  <li>{t.catalog}</li>
                  <li aria-current="page">{t.title}</li>
                </ol>
              </nav>
            </div>
            <button
              type="button"
              className={styles.publish}
              aria-disabled="true"
              aria-describedby="unavailable"
            >
              {t.publish}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          </div>

          <form
            noValidate
            onSubmit={(e) => e.preventDefault()}
            onReset={() => {
              setStatus(t.cleared);
              setResets(resets + 1);
            }}
            onInput={() => setStatus("")}
          >
            <div className={styles.card}>
              <button
                type="button"
                className={styles.upload}
                aria-disabled="true"
                aria-describedby="upload-rules unavailable"
              >
                <FilePlus2 size={20} aria-hidden="true" />
                <strong>{t.upload}</strong>
                <span id="upload-rules">
                  <span>
                    {t.allowed} <bdi dir="ltr">*.jpeg, *.jpg, *.png, *.gif</bdi>
                  </span>
                  <span>{t.maxSize}</span>
                </span>
              </button>
              <div className={styles.fields}>
                <label className={styles.field}>
                  <span>{t.name}</span>
                  <input
                    name="name"
                    placeholder={t.namePlaceholder}
                    autoComplete="off"
                  />
                </label>
                <div className={styles.field}>
                  <label id="parent-label" htmlFor="parent">
                    {t.parent}
                  </label>
                  <Choice
                    key={resets}
                    id="parent"
                    name="parent"
                    className={styles.select}
                    aria-labelledby="parent-label"
                    defaultValue=""
                  >
                    <option value="">{t.parentPlaceholder}</option>
                    {t.parents.map((label, i) => (
                      <option key={label} value={i + 1}>
                        {label}
                      </option>
                    ))}
                  </Choice>
                </div>
                <label className={`${styles.field} ${styles.wide}`}>
                  <span>{t.description}</span>
                  <textarea
                    name="description"
                    placeholder={t.descriptionPlaceholder}
                  />
                </label>
              </div>
            </div>
            <div className={styles.actions}>
              <div className={styles.buttons}>
                <button type="reset" className={styles.cancel}>
                  {t.cancel}
                </button>

                <button
                  type="button"
                  className={styles.save}
                  aria-disabled="true"
                  aria-describedby="unavailable"
                >
                  {t.save}
                </button>
              </div>
              <p id="unavailable" className={styles.reason}>
                {t.reason}
              </p>
              <p role="status" className={styles.status}>
                {status}
              </p>
            </div>
          </form>
        </main>
      </div>
    </div>
  );
}
