import { BusinessStartPage, startMetadata, type Search } from "../../open-business-start";

export const dynamic = "force-dynamic";
export const generateMetadata = () => startMetadata("factory");

/** The application of a factory: how it stands, its documents, and applying again. */
export default function StartPage({ searchParams }: { searchParams: Search }) {
  return <BusinessStartPage kind="factory" searchParams={searchParams} />;
}
