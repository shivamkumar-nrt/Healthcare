import { buildSeoMetadata } from "@/lib/seo";
import { CallDetailPage } from "@/components/tenant/features/call-center/CallDetailPage";

export const metadata = buildSeoMetadata({
  title: "Call Details",
  description: "Review and manage call details in the Call Center workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallDetailPage />;
}

