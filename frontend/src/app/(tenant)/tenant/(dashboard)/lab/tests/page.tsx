import { buildSeoMetadata } from "@/lib/seo";
import { TestCatalogPage } from "@/components/tenant/features/lab/TestCatalogPage";

export const metadata = buildSeoMetadata({
  title: "Tests",
  description: "Review and manage tests in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TestCatalogPage />;
}

