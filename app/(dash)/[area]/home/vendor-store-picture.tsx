"use client";

import Image from "next/image";
import { useState } from "react";
import css from "./vendor-store-details.module.css";

export function VendorStorePicture({ src, label, unavailable }: { src: string | null; label: string; unavailable: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <span className={css.muted}>{unavailable}</span>;
  return <Image className={css.picture} src={src} alt={label} width={240} height={120} unoptimized
    onError={() => setFailed(src)} />;
}
