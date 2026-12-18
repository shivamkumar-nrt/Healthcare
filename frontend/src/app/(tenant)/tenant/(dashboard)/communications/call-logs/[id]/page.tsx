import { buildSeoMetadata } from "@/lib/seo";
import { CallDetailPage } from "@/components/tenant/features/call-center/CallDetailPage";

export const metadata = buildSeoMetadata({
  title: "Call Log Details",
  description: "Review and manage call log details in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallDetailPage />;
}

