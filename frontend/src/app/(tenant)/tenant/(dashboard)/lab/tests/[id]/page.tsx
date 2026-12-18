import { buildSeoMetadata } from "@/lib/seo";
import { ViewTestPage } from "@/components/tenant/features/lab/ViewTestPage";

export const metadata = buildSeoMetadata({
  title: "Test Details",
  description: "Review and manage test details in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewTestPage />;
}

