import { openPolicy, policyMetadata } from "../open-policy";

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return policyMetadata("returns");
}

export default function ReturnsPage() {
  return openPolicy("returns");
}
