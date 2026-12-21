import { CategoryForm } from "./category-form";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  return <CategoryForm lang={lang === "en" ? "en" : "ar"} />;
}
