import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { RegistrationDemo } from "../../../../components/registration-demo/registration";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";

export default async function RegistrationDemoPage() {
  if (
    process.env.SOUQAK_LOCAL_REGISTRATION_DEMO !== "1" ||
    !localReviewRequest(await headers(), process.env.SOUQAK_DASHBOARD_ORIGIN)
  ) {
    notFound();
  }

  const locale =
    (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  return <RegistrationDemo initialLocale={locale} />;
}
