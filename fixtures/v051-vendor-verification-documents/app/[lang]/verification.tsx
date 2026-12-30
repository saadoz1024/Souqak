"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  CloudDownload,
  Globe,
  FileText,
  FileUp,
  House,
  LogOut,
  Palette,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Truck,
  UserRound,
} from "lucide-react";
import { copy } from "./copy";

const navIcons = [House, House, Truck, Truck, Bell, ShieldCheck, Palette];
const current = 1;

// Unavailable actions stay focusable so their reason is announced, but have no
// handler: this review has nothing to read from or write to.
const unavailable = {
  type: "button",
  "aria-disabled": true,
  "aria-describedby": "review-note",
} as const;

export function Verification({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

  // A dragged file is refused. Without this the browser would open it and leave
  // the page. Nothing reads the drag data.
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    const events = ["dragenter", "dragover", "drop"] as const;
    events.forEach((name) => window.addEventListener(name, refuse));
    return () =>
      events.forEach((name) => window.removeEventListener(name, refuse));
  }, []);

  return (
    <div className="page">
      <a className="skip" href="#verification">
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
            lang={lang === "ar" ? "en" : "ar"}
            href={lang === "ar" ? "/en" : "/ar"}
            aria-label={`${t.otherLanguage} - ${t.otherLanguageLabel}`}
          >
            <Globe size={20} aria-hidden="true" />
            <span>{t.otherLanguage}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="bar">
          <p className="logo">
            <span className="mark" aria-hidden="true" />
            {t.brand}
          </p>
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
              <span className="avatar">
                <UserRound size={20} aria-hidden="true" />
              </span>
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
        <nav aria-label={t.menu} data-open={menuOpen}>
          <button
            type="button"
            className="menuToggle"
            aria-expanded={menuOpen}
            aria-controls="side-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.menu}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {/* Destinations are plain text: none is reachable from this review. */}
          <ul id="side-menu" className="menu">
            <li className="item back">
              <Back size={20} aria-hidden="true" />
              <span>{t.back}</span>
            </li>
            {t.nav.map((label, i) => {
              const Icon = navIcons[i];
              return (
                <li
                  key={i}
                  className="item"
                  aria-current={i === current ? "page" : undefined}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                </li>
              );
            })}
            <li className="item logout">
              <LogOut size={20} aria-hidden="true" />
              <span>{t.logout}</span>
            </li>
          </ul>
        </nav>

        <main id="verification" tabIndex={-1}>
          <div className="band">
            <div className="heading">
              <div>
                <h1>{t.title}</h1>
                <p>{t.lead}</p>
              </div>
              <p id="review-note" className="review">
                {t.review}
              </p>
            </div>

            <div className="card">
              <div className="panel">
                <button {...unavailable} className="drop">
                  <FileUp size={20} aria-hidden="true" />
                  <strong>{t.drop}</strong>
                  <span>{t.limit}</span>
                </button>

                <ul className="files" aria-label={t.files}>
                  <li className="file">
                    <PdfIcon />
                    <div className="detail">
                      <p className="inline">
                        <strong>{t.fileName}</strong>
                        <span aria-hidden="true">·</span>
                        <span>{t.uploadingSize}</span>
                      </p>
                      <div className="upload">
                        <div
                          className="progress"
                          role="progressbar"
                          aria-label={t.progress}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={90}
                        >
                          <span />
                        </div>
                        <span className="percent" dir="ltr">
                          90%
                        </span>
                      </div>
                    </div>
                    <div className="tools">
                      <button
                        {...unavailable}
                        className="icon"
                        aria-label={`${t.remove}: ${t.fileName}, ${t.uploadingSize}`}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                  <li className="file">
                    <PdfIcon />
                    <div className="detail">
                      <p>
                        <strong>{t.fileName}</strong>
                      </p>
                      <p>{t.uploadedSize}</p>
                    </div>
                    <div className="tools">
                      <button
                        {...unavailable}
                        className="icon"
                        aria-label={`${t.download}: ${t.fileName}, ${t.uploadedSize}`}
                      >
                        <CloudDownload size={18} aria-hidden="true" />
                      </button>
                      <button
                        {...unavailable}
                        className="icon shaded"
                        aria-label={`${t.remove}: ${t.fileName}, ${t.uploadedSize}`}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                </ul>
              </div>

              <div className="actions">
                <button {...unavailable} className="action previous">
                  <Back size={18} aria-hidden="true" />
                  {t.previous}
                </button>
                <button {...unavailable} className="action send">
                  {t.send}
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function PdfIcon() {
  return (
    <span className="pdf" aria-hidden="true">
      <FileText size={34} strokeWidth={1} />
      <b>PDF</b>
    </span>
  );
}
