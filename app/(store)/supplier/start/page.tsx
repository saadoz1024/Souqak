import { BusinessStartPage, startMetadata, type Search } from "../../open-business-start";

export const dynamic = "force-dynamic";
export const generateMetadata = () => startMetadata("supplier");

/** The application of a supplier: how it stands, its documents, and applying again. */
export default function StartPage({ searchParams }: { searchParams: Search }) {
  return <BusinessStartPage kind="supplier" searchParams={searchParams} />;
}
