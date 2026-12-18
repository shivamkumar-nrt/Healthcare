import { buildSeoMetadata } from "@/lib/seo";
import { IndentsPage } from "@/components/tenant/features/pharmacy/IndentsPage";

export const metadata = buildSeoMetadata({
  title: "Indents",
  description:
    "Review department store indents and what they consumed in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <IndentsPage />;
}
