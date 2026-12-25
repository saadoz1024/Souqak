import { openPolicy, policyMetadata } from "../open-policy";

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return policyMetadata("about");
}

export default function AboutPage() {
  return openPolicy("about");
}
