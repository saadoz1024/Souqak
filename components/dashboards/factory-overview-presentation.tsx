import type { ReactNode } from "react";
import type { DashboardHomeProps } from "./home-contract";
import styles from "./factory-overview-presentation.module.css";

export function FactoryPresentationHeading({ title, description }: {
  title: string;
  description?: string;
}) {
  return (
    <div className={styles.heading}>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
  );
}

export function FactoryPresentationMetric({ label, value, icon }: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={styles.metric}>
      {icon && <span className={styles.icon} aria-hidden="true">{icon}</span>}
      <dl>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </dl>
    </div>
  );
}

type OverviewPresentationProps = Pick<DashboardHomeProps, "lang"> & {
  heading: ReactNode;
  metrics?: ReactNode;
  quickActions?: ReactNode;
  recentRequests?: ReactNode;
  rankedProducts?: ReactNode;
  notifications?: ReactNode;
  revenue?: ReactNode;
};

export function FactoryOverviewPresentation({
  lang, heading, metrics, quickActions, recentRequests, rankedProducts, notifications, revenue,
}: OverviewPresentationProps) {
  return (
    <div className={styles.overview} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      {heading}
      <div className={styles.content}>
        {metrics && <div className={styles.metrics}>{metrics}</div>}
        {quickActions}
        {recentRequests}
        {rankedProducts}
        {(notifications || revenue) && (
          <div className={styles.activity}>
            {notifications}
            {revenue}
          </div>
        )}
      </div>
    </div>
  );
}

export function FactoryOverviewQuickActions({ title, children }: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.quickActions} aria-label={title}>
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
