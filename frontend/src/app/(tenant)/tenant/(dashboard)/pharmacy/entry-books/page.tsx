import { buildSeoMetadata } from "@/lib/seo";
import { EntryBooksPage } from "@/components/tenant/features/pharmacy/accounting/EntryBooksPage";

export const metadata = buildSeoMetadata({
  title: "Entry Books",
  description: "Day book and the receipt, payment, journal, sale and purchase registers in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <EntryBooksPage />;
}
