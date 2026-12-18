import { buildSeoMetadata } from "@/lib/seo";
import { AddTestPage } from "@/components/tenant/features/lab/AddTestPage";

export const metadata = buildSeoMetadata({
  title: "Create Test",
  description: "Review and manage create test in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AddTestPage />;
}

