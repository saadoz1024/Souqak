"use client";

import { useId, type ReactNode } from "react";
import { UserRound, X } from "lucide-react";
import type { Locale } from "../lib/catalog";
import styles from "./guest-header-panels.module.css";

function GuestHeaderPanel({
  kind,
  title,
  message,
  closeLabel,
  icon,
}: {
  kind: "profile" | "alerts";
  title: string;
  message: string;
  closeLabel: string;
  icon: ReactNode;
}) {
  const id = useId();
  const triggerId = id + "-trigger";
  const titleId = id + "-title";

  return (
    <>
      <button
        type="button"
        id={triggerId}
        className={`icon ${styles.trigger}`}
        aria-label={title}
        aria-controls={id}
        popoverTarget={id}
        onClick={(event) => event.currentTarget.focus({ preventScroll: true })}
      >
        {icon}
      </button>
      <section
        id={id}
        className={styles.panel}
        data-testid={`guest-${kind}-panel`}
        aria-labelledby={titleId}
        popover="auto"
        onBeforeToggle={(event) => {
          if (event.newState !== "open") return;
          const panel = event.currentTarget;
          const trigger = panel.previousElementSibling;
          if (trigger) {
            panel.style.setProperty(
              "--trigger-bottom",
              `${trigger.getBoundingClientRect().bottom}px`,
            );
          }
        }}
        onToggle={(event) => {
          if (event.newState === "open") {
            event.currentTarget.querySelector("button")?.focus();
          }
        }}
        onBlur={(event) => {
          const panel = event.currentTarget;
          const next = event.relatedTarget;
          // The trigger must still be able to toggle its own open panel.
          if (next && next.id !== triggerId && !panel.contains(next)) {
            panel.hidePopover();
          }
        }}
      >
        <div className={styles.heading}>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon"
            aria-label={closeLabel}
            popoverTarget={id}
            popoverTargetAction="hide"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p>{message}</p>
      </section>
    </>
  );
}

export function GuestHeaderPanels({ lang }: { lang: Locale }) {
  const ar = lang === "ar";
  const closeLabel = ar ? "إغلاق" : "Close";

  return (
    <>
      <GuestHeaderPanel
        kind="profile"
        title={ar ? "الملف الشخصي" : "Profile"}
        message={ar ? "أنت تتصفح كزائر." : "You’re browsing as a guest."}
        closeLabel={closeLabel}
        icon={<UserRound size={22} aria-hidden="true" />}
      />
      <GuestHeaderPanel
        kind="alerts"
        title={ar ? "التنبيهات" : "Notifications"}
        message={
          ar
            ? "تنبيهات الحساب غير متاحة للزوار."
            : "Account notifications are unavailable for guests."
        }
        closeLabel={closeLabel}
        icon={<img alt="" src="/design/bell.svg" />}
      />
    </>
  );
}
