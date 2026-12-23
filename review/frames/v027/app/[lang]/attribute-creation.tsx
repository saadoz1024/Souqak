"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  Boxes,
  ChartPie,
  ChevronDown,
  Factory,
  FileUp,
  House,
  LogOut,
  Package,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  UserCircle,
  Users,
  Wallet,
} from "lucide-react";
import { Choice } from "../../../../../components/choice";
import { copy } from "./copy";

const navIcons = [
  House,
  Package,
  ShoppingBag,
  Users,
  ChartPie,
  Factory,
  Package,
];

export function AttributeCreation({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [groupOpen, setGroupOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  // The server renders disabled fields so nothing can be typed before React owns them.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return (
    <div className="page">
      <a className="skip" href="#attribute">
        {t.skip}
      </a>
      <header>
        <div className="top">
          <ul className="topLinks">
            {t.topLinks.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
          <a
            className="language"
            href={lang === "ar" ? "/en" : "/ar"}
            aria-label={`${t.otherLanguage} - ${t.otherLanguageLabel}`}
          >

            <span>{t.otherLanguage}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="bar">
          <strong className="logo">{lang === "ar" ? "سوقك" : "Souqak"}</strong>
          <div className="search">
            <span className="allCategories" aria-hidden="true">
              {t.allCategories}
              <ChevronDown size={16} />
            </span>
            <Search size={24} aria-hidden="true" />
            <input disabled aria-label={t.search} placeholder={t.search} />
          </div>
          <div className="account">
            <span role="img" aria-label={t.account}>
              <UserCircle size={32} aria-hidden="true" />
            </span>
            <span role="img" aria-label={t.notifications}>
              <Bell size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </span>
            <span role="img" aria-label={t.cart}>
              <ShoppingCart size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </span>
          </div>
        </div>
      </header>

      <div className="shell">
        <nav aria-label={t.dashboard} data-open={menuOpen}>
          <h2>{t.dashboard}</h2>
          <button
            type="button"
            className="menuToggle"
            aria-expanded={menuOpen}
            aria-controls="side-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.dashboard}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {/* Destinations are plain text: none is reachable from this review. */}
          <ul id="side-menu" className="menu">
            {t.nav.map((label, i) => {
              const Icon = navIcons[i];
              return (
                <li key={label} className="item">
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                  {i === 1 && <b>8</b>}
                </li>
              );
            })}
            <li>
              <button
                type="button"
                className="item group"
                aria-expanded={groupOpen}
                aria-controls="taxonomy-menu"
                onClick={() => setGroupOpen(!groupOpen)}
              >
                <Boxes size={20} aria-hidden="true" />
                <span>{t.group}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
              <ul id="taxonomy-menu" className="subnav" hidden={!groupOpen}>
                {t.subnav.map((label, i) => (
                  <li key={label} data-current={i === 1 || undefined}>
                    {label}
                  </li>
                ))}
              </ul>
            </li>
            <li className="item">
              <Users size={20} aria-hidden="true" />
              <span>{t.customers}</span>
            </li>
            <li className="item">
              <Wallet size={20} aria-hidden="true" />
              <span>{t.wallet}</span>
            </li>
            <li className="item">
              <Store size={20} aria-hidden="true" />
              <span>{t.buy}</span>
            </li>
            <li className="item logout">
              <LogOut size={20} aria-hidden="true" />
              <span>{t.logout}</span>
            </li>
            <li className="item">
              <Settings size={20} aria-hidden="true" />
              <span>{t.settings}</span>
            </li>
          </ul>
        </nav>

        <main id="attribute" tabIndex={-1}>
          <div className="heading">
            <div>
              <h1>{t.title}</h1>
              <p className="crumbs">
                <span>{t.group}</span>
                <span aria-hidden="true">/</span>
                <span className="here">{t.title}</span>
              </p>
            </div>
            <button
              type="button"
              className="secondary publish"
              disabled
              aria-describedby="review-note"
            >
              {t.publish}
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          </div>

          <form
            aria-label={t.form}
            autoComplete="off"
            onSubmit={(event) => event.preventDefault()}
          >
            <fieldset className="card" disabled={!ready}>
              <button
                type="button"
                className="upload"
                disabled
                aria-describedby="upload-reason"
              >
                <FileUp size={20} aria-hidden="true" />
                <strong>{t.upload}</strong>
                <span>{t.formats}</span>
                <span>{t.size}</span>
                <em id="upload-reason">{t.uploadReason}</em>
              </button>
              <div className="fields">
                <label className="field">
                  <span>{t.name}</span>
                  <input name="name" placeholder={t.namePlaceholder} />
                </label>
                <label className="field">
                  <span>{t.values}</span>
                  <input name="values" placeholder={t.valuesPlaceholder} />
                </label>
                <div className="field quiet">
                  <label id="option-type-label" htmlFor="option-type">{t.type}</label>
                  <Choice
                    id="option-type"
                    name="type"
                    defaultValue=""
                    aria-labelledby="option-type-label option-type"
                    disabled={!ready}
                  >
                    <option value="" disabled>
                      {t.typePlaceholder}
                    </option>
                    {t.types.map((label, i) => (
                      <option key={label} value={i}>
                        {label}
                      </option>
                    ))}
                  </Choice>
                </div>
                <div className="field">
                  <label id="category-label" htmlFor="category">{t.category}</label>
                  <Choice
                    id="category"
                    name="category"
                    defaultValue=""
                    aria-labelledby="category-label category"
                    disabled={!ready}
                  >
                    <option value="" disabled>
                      {t.categoryPlaceholder}
                    </option>
                    {t.categories.map((label, i) => (
                      <option key={label} value={i}>
                        {label}
                      </option>
                    ))}
                  </Choice>
                </div>
                <label className="field wide">
                  <span>{t.description}</span>
                  <textarea
                    name="description"
                    placeholder={t.descriptionPlaceholder}
                  />
                </label>
              </div>
            </fieldset>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                disabled
                aria-describedby="review-note"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                className="primary"
                disabled
                aria-describedby="review-note"
              >
                {t.save}
              </button>
              <p id="review-note">{t.review}</p>
            </div>
          </form>
        </main>
      </div>
    </div>
  );
}
