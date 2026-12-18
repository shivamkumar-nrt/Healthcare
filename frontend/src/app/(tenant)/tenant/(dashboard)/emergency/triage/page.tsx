import { buildSeoMetadata } from "@/lib/seo";
import { TriageQueuePage } from "@/components/tenant/features/emergency/TriageQueuePage";

export const metadata = buildSeoMetadata({
  title: "Triage",
  description: "Review and manage triage in the Emergency workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TriageQueuePage />;
}

