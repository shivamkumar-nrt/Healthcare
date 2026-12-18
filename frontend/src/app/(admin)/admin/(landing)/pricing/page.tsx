import { buildSeoMetadata } from "@/lib/seo";
import { PricingPageContent } from "@/components/admin/landing/MarketingPages";

export const metadata = buildSeoMetadata({
  title: "Pricing - Hospital Management Software Plans",
  description:
    "Simple monthly plans for clinics and hospitals. No servers to install, longer terms cost less, and you can add users and branches as you grow.",
});

export default function PricingPage() {
  return <PricingPageContent />;
}
