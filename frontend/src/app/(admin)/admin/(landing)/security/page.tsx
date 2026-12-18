import { buildSeoMetadata } from "@/lib/seo";
import { SecurityContent } from "@/components/admin/landing/MarketingPages";

export const metadata = buildSeoMetadata({
  title: "Security & Data Protection",
  description:
    "Hospital-level data isolation, role-based access, strong sign-in, activity logs and private documents: how patient data is protected on the platform.",
});

export default function SecurityPage() {
  return <SecurityContent />;
}
