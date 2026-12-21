import styles from "./onboarding.module.css";

export function PreviewField({
  label,
  example,
}: {
  label: string;
  example?: string;
}) {
  return (
    <div className={styles.field}>
      <strong>{label}</strong>
      <span className={styles.fieldBox}>{example}</span>
    </div>
  );
}
