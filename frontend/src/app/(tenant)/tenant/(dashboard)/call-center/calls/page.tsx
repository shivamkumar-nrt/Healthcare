import { buildSeoMetadata } from "@/lib/seo";
import { CallLogsPage } from "@/components/tenant/features/call-center/CallLogsPage";

export const metadata = buildSeoMetadata({
  title: "Calls",
  description: "Review and manage calls in the Call Center workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallLogsPage />;
}

