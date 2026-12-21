import { PolicyPage, policyMetadata } from "../policy-page";

export function generateMetadata() {
  return policyMetadata("about");
}

export default function Page() {
  return <PolicyPage page="about" />;
}
