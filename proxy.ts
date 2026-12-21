import { type NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const languages = request.nextUrl.searchParams.getAll("lang");
  if (
    process.env.SOUQAK_LOCAL_HELP_CENTER_DEMO !== "1" ||
    languages.length === 0
  ) {
    return NextResponse.next();
  }

  // The shared storefront layout and W051 read the same request-only preference.
  request.cookies.set(
    "souqak-lang",
    languages.length === 1 && languages[0] === "en" ? "en" : "ar",
  );
  return NextResponse.next({ request: { headers: request.headers } });
}

export const config = { matcher: "/demo/help-center" };
