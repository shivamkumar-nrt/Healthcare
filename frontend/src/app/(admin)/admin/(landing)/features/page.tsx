import { buildSeoMetadata } from "@/lib/seo";
import { FeaturesOverview } from "@/components/admin/landing/MarketingPages";

export const metadata = buildSeoMetadata({
  title: "Hospital Management Software Features",
  description:
    "OPD, IPD and bed management, OT, nursing, pharmacy, laboratory, billing with GST, insurance and TPA, AI scribe, patient portal and multi-branch, on one patient record.",
});

export default function FeaturesPage() {
  return <FeaturesOverview />;
}
