import type { ReactNode } from "react";
import styles from "./device-mockups.module.css";

export default function MacbookMockup({ children }: { children: ReactNode }) {
  return (
    <div className={styles.laptop} data-device="laptop">
      <div className={styles.lid}>
        <div className={styles.laptopScreen}>{children}</div>
      </div>
    </div>
  );
}
