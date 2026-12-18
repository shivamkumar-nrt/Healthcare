import { buildSeoMetadata } from "@/lib/seo";
import { CallCenterDashboardPage } from "@/components/tenant/features/call-center/CallCenterDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Call Dashboard",
  description: "Review and manage call dashboard in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallCenterDashboardPage />;
}

