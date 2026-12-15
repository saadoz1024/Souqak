import type { ReactNode } from "react";
import styles from "./device-mockups.module.css";

export default function PhoneMockup({ children }: { children: ReactNode }) {
  return (
    <div className={styles.phone} data-device="phone">
      <div className={styles.phoneScreen}>{children}</div>
    </div>
  );
}
