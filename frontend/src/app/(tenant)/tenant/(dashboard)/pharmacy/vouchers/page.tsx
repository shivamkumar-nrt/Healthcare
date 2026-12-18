import { buildSeoMetadata } from "@/lib/seo";
import { VoucherEntryPage } from "@/components/tenant/features/pharmacy/accounting/VoucherEntryPage";

export const metadata = buildSeoMetadata({
  title: "Voucher Entry",
  description: "Enter receipts, payments, contras and journals in the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <VoucherEntryPage />;
}
