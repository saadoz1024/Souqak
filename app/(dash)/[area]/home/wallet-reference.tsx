"use client";

import { useState } from "react";
import type { Locale } from "../../../../lib/catalog";
import styles from "./vendor-wallet.module.css";

export function WalletReference({ lang, enabled, account, href }: {
  lang: Locale; enabled: boolean; account: string; href: string;
}) {
  const [state, setState] = useState<"idle" | "loading" | "failed" | "downloaded">("idle");
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  async function download() {
    setState("loading");
    try {
      const response = await fetch(href, { headers: { "x-souqak-account": account }, cache: "no-store", redirect: "error" });
      if (!response.ok) throw Error("Download refused");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "wallet-reference.txt";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState("downloaded");
    } catch {
      setState("failed");
    }
  }

  return <div className={styles.reference}>
    <button type="button" className={styles.action} disabled={!enabled || state === "loading"}
      aria-describedby={!enabled ? "wallet-reference-unavailable" : undefined} onClick={download}>
      {state === "loading" ? t("جارٍ التحميل…", "Downloading…") : t("تحميل مرجع المعاملة", "Download transaction reference")}
    </button>
    {!enabled && <p id="wallet-reference-unavailable">{t("تحميل المرجع غير متاح لهذه المعاملة.", "Reference download is unavailable for this transaction.")}</p>}
    {state === "failed" && <p role="alert">{t("تعذّر تحميل المرجع. حدّث الصفحة وحاول مرة أخرى.", "Couldn’t download the reference. Refresh and try again.")}</p>}
    {state === "downloaded" && <p role="status">{t("بدأ تحميل المرجع.", "Reference download started.")}</p>}
  </div>;
}
