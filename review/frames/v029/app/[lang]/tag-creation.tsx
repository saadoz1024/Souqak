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
  ShoppingCart,
  ShoppingBag,
  ShoppingBasket,
  UserCircle,
  Users,
  Wallet,
  type LucideIcon,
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

function Item({
  icon: Icon,
  label,
  className = "",
  badge,
}: {
  icon: LucideIcon;
  label: string;
  className?: string;
  badge?: number;
}) {
  return (
    <li className={`item ${className}`}>
      <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
      <span>{label}</span>
      {badge !== undefined && <b>{badge}</b>}
    </li>
  );
}

// The accessible name carries the visible value as well as the field label.
function Select({
  id,
  label,
  placeholder,
  options,
  disabled,
  quiet,
}: {
  id: string;
  label: string;
  placeholder: string;
  options: string[];
  disabled: boolean;
  quiet?: boolean;
}) {
  const [value, setValue] = useState("");
  return (
    <div className={quiet ? "field quiet" : "field"}>
      <label htmlFor={id}>{label}</label>
      <Choice
        id={id}
        name={id}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label={`${label}: ${value === "" ? placeholder : options[Number(value)]}`}
        disabled={disabled}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((option, i) => (
          <option key={option} value={i}>
            {option}
          </option>
        ))}
      </Choice>
    </div>
  );
}

export function TagCreation({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [groupOpen, setGroupOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  // Fields stay disabled until React owns them, so early typing is not lost.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  return (
    <>
      <a className="skip" href="#tag">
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
            aria-label={`${t.otherLanguage} - ${t.otherLanguageName}`}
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
            <button type="button" disabled aria-label={t.account}>
              <UserCircle size={32} aria-hidden="true" />
            </button>
            <button type="button" disabled aria-label={`${t.notifications} 0`}>
              <Bell size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </button>
            <button type="button" disabled aria-label={`${t.cart} 0`}>
              <ShoppingCart size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </button>
          </div>
        </div>
      </header>

      <div className="shell">
        <nav aria-label={t.dashboard} data-open={menuOpen}>
          <h2>{t.dashboard}</h2>
          <button
            type="button"
            className="menuToggle"
            disabled={!ready}
            aria-expanded={menuOpen}
            aria-controls="side-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.dashboard}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {/* Destinations are plain text, so none can be followed. */}
          <ul id="side-menu" className="menu">
            {t.nav.map((label, i) => (
              <Item
                key={label}
                icon={navIcons[i]}
                label={label}
                badge={i === 1 ? 8 : undefined}
              />
            ))}
            <li>
              <button
                type="button"
                className="item group"
                disabled={!ready}
                aria-expanded={groupOpen}
                aria-controls="taxonomy"
                onClick={() => setGroupOpen(!groupOpen)}
              >
                <Boxes size={18} aria-hidden="true" />
                <span>{t.group}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </button>
              <ul id="taxonomy" className="subnav" hidden={!groupOpen}>
                {/* The frame highlights the attribute list on this tag screen. */}
                {t.subnav.map((label, i) => (
                  <li key={label} data-current={i === 1 || undefined}>
                    {label}
                  </li>
                ))}
              </ul>
            </li>
            <Item icon={Users} label={t.customers} />
            <Item icon={Wallet} label={t.wallet} />
            <Item icon={ShoppingBasket} label={t.buy} className="tight" />
            <Item icon={LogOut} label={t.logout} className="tight logout" />
            <Item icon={Settings} label={t.settings} className="tight" />
          </ul>
        </nav>

        <main id="tag" tabIndex={-1}>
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
                <FileUp size={20} strokeWidth={1.5} aria-hidden="true" />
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
                  <span>{t.slug}</span>
                  <input
                    name="slug"
                    className="slug"
                    dir="ltr"
                    placeholder={t.slug}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </label>
                <Select
                  id="option-type"
                  label={t.type}
                  placeholder={t.typePlaceholder}
                  options={t.types}
                  disabled={!ready}
                  quiet
                />
                <Select
                  id="category"
                  label={t.category}
                  placeholder={t.categoryPlaceholder}
                  options={t.categories}
                  disabled={!ready}
                />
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
    </>
  );
}
