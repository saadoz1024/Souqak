import type { ReactNode } from "react";
import type { DashboardHomeProps } from "./home-contract";
import styles from "./factory-requests-presentation.module.css";

type RequestsPresentationProps = Pick<DashboardHomeProps, "lang"> & {
  heading: ReactNode;
  headingAction?: ReactNode;
  metrics?: ReactNode;
  search?: ReactNode;
  filters?: ReactNode;
  children: ReactNode;
  pagination?: ReactNode;
};

export function FactoryRequestsPresentation({
  lang, heading, headingAction, metrics, search, filters, children, pagination,
}: RequestsPresentationProps) {
  return (
    <div className={styles.requests} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      <div className={styles.header}>
        {heading}
        {headingAction}
      </div>
      <div className={styles.content}>
        {metrics && <div className={styles.metrics}>{metrics}</div>}
        {(search || filters) && (
          <div className={styles.toolbar}>
            {search && <div className={styles.search}>{search}</div>}
            {filters && <div className={styles.filters}>{filters}</div>}
          </div>
        )}
        <div className={styles.results}>{children}</div>
        {pagination}
      </div>
    </div>
  );
}

export function FactoryRequestsPaginationLayout({ count, navigation, pageSize, className }: {
  count: ReactNode;
  navigation: ReactNode;
  pageSize: ReactNode;
  className: string;
}) {
  return (
    <footer className={`${styles.pagination} ${className}`}>
      <div>{count}</div>
      <div>{navigation}</div>
      <div className={styles.pageSize}>{pageSize}</div>
    </footer>
  );
}
