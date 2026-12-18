import { buildSeoMetadata } from "@/lib/seo";
import { DoctorMySchedulePage } from "@/components/tenant/features/schedule/DoctorMySchedulePage";

export const metadata = buildSeoMetadata({
  title: "Weekly",
  description: "Review and manage weekly in the My Schedule workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DoctorMySchedulePage />;
}


