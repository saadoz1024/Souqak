import type { ComponentPropsWithoutRef } from "react";
import styles from "./glass-folder-cards.module.css";

type FolderProps =
  | (ComponentPropsWithoutRef<"a"> & { href: string })
  | (ComponentPropsWithoutRef<"div"> & { href?: undefined });

export default function GlassFolder(props: FolderProps) {
  const className = [styles.folder, props.className].filter(Boolean).join(" ");
  return props.href === undefined ? (
    <div {...props} className={className} data-glass-folder="" />
  ) : (
    <a {...props} className={className} data-glass-folder="" />
  );
}
