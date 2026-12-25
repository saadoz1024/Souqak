import { openPolicy, policyMetadata } from "../open-policy";

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return policyMetadata("privacy");
}

export default function PrivacyPage() {
  return openPolicy("privacy");
}
