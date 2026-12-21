import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { RecoveryDemo } from "../../../../components/recovery-demo/recovery";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";

export default async function RecoveryDemoPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  if (
    process.env.SOUQAK_LOCAL_RECOVERY_DEMO !== "1" ||
    !localReviewRequest(await headers(), process.env.SOUQAK_DASHBOARD_ORIGIN)
  ) {
    notFound();
  }

  const { lang } = await searchParams;
  return (
    <RecoveryDemo
      initialLocale={lang === "en" ? "en" : "ar"}
      signInEnabled={process.env.SOUQAK_LOCAL_SIGN_IN_DEMO === "1"}
    />
  );
}
