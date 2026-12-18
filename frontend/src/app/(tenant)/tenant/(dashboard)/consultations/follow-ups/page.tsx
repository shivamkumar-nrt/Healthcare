import { buildSeoMetadata } from "@/lib/seo";
import { FollowUpManagementPage } from "@/components/tenant/features/consultations/FollowUpManagementPage";

export const metadata = buildSeoMetadata({
  title: "Follow Ups",
  description: "Review and manage follow ups in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <FollowUpManagementPage />;
}

