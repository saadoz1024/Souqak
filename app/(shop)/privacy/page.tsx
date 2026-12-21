import { PolicyPage, policyMetadata } from "../policy-page";

export function generateMetadata() {
  return policyMetadata("privacy");
}

export default function Page() {
  return <PolicyPage page="privacy" />;
}
