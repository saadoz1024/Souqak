import { PolicyPage, policyMetadata } from "../policy-page";

export function generateMetadata() {
  return policyMetadata("returns");
}

export default function Page() {
  return <PolicyPage page="returns" />;
}
