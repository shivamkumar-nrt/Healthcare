import { buildSeoMetadata } from "@/lib/seo";
import { ResultEntryPage } from "@/components/tenant/features/lab/ResultEntryPage";

export const metadata = buildSeoMetadata({
  title: "Result Entry",
  description: "Review and manage result entry in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ResultEntryPage />;
}

