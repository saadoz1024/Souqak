import type { ReactNode } from "react";
import type { DashboardHomeProps } from "./home-contract";
import styles from "./factory-overview-presentation.module.css";

export function FactoryPresentationHeading({ title, description }: {
  title: string;
  description?: ReactNode;
}) {
  return (
    <div className={styles.heading}>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
  );
}

export function FactoryPresentationMetric({ label, value, icon, id, tab, status, onClick }: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  id: string;
  tab: string;
  status?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={styles.metric} data-testid={`kpi-${id}`}
      data-tab={tab} data-status={status} onClick={onClick}>
      {icon && <span className={styles.icon} aria-hidden="true">{icon}</span>}
      <span className={styles.metricText}>
        <span>{label}</span>
        <strong>{value}</strong>
      </span>
    </button>
  );
}

type OverviewPresentationProps = Pick<DashboardHomeProps, "lang"> & {
  heading: ReactNode;
  metrics?: ReactNode;
  quickActions?: ReactNode;
  recentRequests?: ReactNode;
  productAndQuotePreviews?: ReactNode;
  notifications?: ReactNode;
  dailyRequests?: ReactNode;
};

export function FactoryOverviewPresentation({
  lang, heading, metrics, quickActions, recentRequests, productAndQuotePreviews, notifications, dailyRequests,
}: OverviewPresentationProps) {
  return (
    <div className={styles.overview} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      {heading}
      <div className={styles.content}>
        {metrics && <div className={styles.metrics}>{metrics}</div>}
        {quickActions}
        {recentRequests}
        {(notifications || dailyRequests) && (
          <div className={styles.activity}>
            {dailyRequests}
            {notifications}
          </div>
        )}
        {productAndQuotePreviews}
      </div>
    </div>
  );
}

export function FactoryOverviewQuickActions({ title, children }: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.quickActions} aria-label={title} data-testid="factory-quick">
      <h2>{title}</h2>
      <div className={styles.quickGrid}>{children}</div>
    </section>
  );
}

export function FactoryOverviewQuickAction({ label, icon, reason, onClick }: {
  label: string;
  icon: ReactNode;
} & ({ onClick: () => void; reason?: never } | { onClick?: never; reason: string })) {
  return (
    <button type="button" className={styles.quickAction} onClick={onClick} disabled={!onClick}>
      <span className={styles.icon} aria-hidden="true">{icon}</span>
      <span>{label}</span>
      {reason && <small>{reason}</small>}
    </button>
  );
}
