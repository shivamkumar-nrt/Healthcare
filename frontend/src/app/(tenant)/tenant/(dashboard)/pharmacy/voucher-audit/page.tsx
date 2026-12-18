import { buildSeoMetadata } from "@/lib/seo";
import { VoucherAuditPage } from "@/components/tenant/features/pharmacy/accounting/VoucherAuditPage";

export const metadata = buildSeoMetadata({
  title: "Voucher Audit",
  description: "Verify entries and run double-entry checks over the Pharmacy books in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <VoucherAuditPage />;
}
