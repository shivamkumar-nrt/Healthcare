import { buildSeoMetadata } from "@/lib/seo";
import { AboutContent } from "@/components/admin/landing/MarketingPages";

export const metadata = buildSeoMetadata({
  title: "About Us",
  description:
    "We build hospital information management software that connects every department on one patient record, so hospitals can focus on care.",
});

export default function AboutPage() {
  return <AboutContent />;
}
