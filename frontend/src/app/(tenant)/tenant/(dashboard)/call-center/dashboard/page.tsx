import { buildSeoMetadata } from "@/lib/seo";
import { CallCenterDashboardPage } from "@/components/tenant/features/call-center/CallCenterDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Call Center workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallCenterDashboardPage />;
}

