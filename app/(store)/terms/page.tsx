import { openPolicy, policyMetadata } from "../open-policy";

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return policyMetadata("terms");
}

export default function TermsPage() {
  return openPolicy("terms");
}
