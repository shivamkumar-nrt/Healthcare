import { buildSeoMetadata } from "@/lib/seo";
import { AddTestPage } from "@/components/tenant/features/lab/AddTestPage";

export const metadata = buildSeoMetadata({
  title: "Edit Test",
  description: "Review and manage edit test in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AddTestPage />;
}

