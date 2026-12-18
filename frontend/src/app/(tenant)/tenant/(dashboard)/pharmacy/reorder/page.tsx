import { buildSeoMetadata } from "@/lib/seo";
import { ReorderSuggestionsPage } from "@/components/tenant/features/pharmacy/ReorderSuggestionsPage";

export const metadata = buildSeoMetadata({
  title: "Reorder Suggestions",
  description:
    "Turn sales velocity into purchase orders in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReorderSuggestionsPage />;
}
