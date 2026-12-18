import { buildSeoMetadata } from "@/lib/seo";
import { ReplacementsPage } from "@/components/tenant/features/pharmacy/transactions/ReplacementsPage";

export const metadata = buildSeoMetadata({
  title: "Replacements",
  description: "Like-for-like swaps issued to customers and claimed from distributors in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReplacementsPage />;
}
