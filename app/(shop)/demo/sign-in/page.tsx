import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { SignInDemo } from "../../../../components/sign-in-demo/sign-in";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";

export default async function SignInDemoPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  if (
    process.env.SOUQAK_LOCAL_SIGN_IN_DEMO !== "1" ||
    !localReviewRequest(await headers(), process.env.SOUQAK_DASHBOARD_ORIGIN)
  ) {
    notFound();
  }

  const { lang } = await searchParams;
  const preferredLanguage = lang ?? (await cookies()).get("souqak-lang")?.value;
  return (
    <SignInDemo
      initialLocale={preferredLanguage === "en" ? "en" : "ar"}
      recoveryEnabled={process.env.SOUQAK_LOCAL_RECOVERY_DEMO === "1"}
    />
  );
}
