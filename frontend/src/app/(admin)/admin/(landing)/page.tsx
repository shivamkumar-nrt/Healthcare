import { buildSeoMetadata } from "@/lib/seo";
import Landing from "@/components/admin/landing/Landing";

export const metadata = buildSeoMetadata({
  title: "Hospital Management Platform",
  description: "One platform for OPD, IPD, OT, pharmacy, lab, billing and insurance - every hospital department on the same patient record.",
});

export default function LandingPage() {
  return <Landing />;
}

