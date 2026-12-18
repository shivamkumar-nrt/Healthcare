import { buildSeoMetadata } from "@/lib/seo";
import { NursingStationPage } from "@/components/tenant/features/ipd/NursingStationPage";

export const metadata = buildSeoMetadata({
  title: "Nursing Station",
  description: "Review and manage nursing station in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <NursingStationPage />;
}

