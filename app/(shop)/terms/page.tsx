import { PolicyPage, policyMetadata } from "../policy-page";

export function generateMetadata() {
  return policyMetadata("terms");
}

export default function Page() {
  return <PolicyPage page="terms" />;
}
