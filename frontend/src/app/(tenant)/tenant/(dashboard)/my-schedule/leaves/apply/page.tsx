import { buildSeoMetadata } from "@/lib/seo";
import { DoctorApplyLeavePage } from "@/components/tenant/features/schedule/DoctorApplyLeavePage";

export const metadata = buildSeoMetadata({
  title: "Apply Leave",
  description: "Review and manage apply leave in the My Schedule workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DoctorApplyLeavePage />;
}


