import { buildSeoMetadata } from "@/lib/seo";
import { CallLogsPage } from "@/components/tenant/features/call-center/CallLogsPage";

export const metadata = buildSeoMetadata({
  title: "Call Logs",
  description: "Review and manage call logs in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CallLogsPage />;
}

