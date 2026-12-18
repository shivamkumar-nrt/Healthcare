import { buildSeoMetadata } from "@/lib/seo";
import { BankReconciliationPage } from "@/components/tenant/features/pharmacy/accounting/BankReconciliationPage";

export const metadata = buildSeoMetadata({
  title: "Bank Reconciliation",
  description: "Reconcile the bank statement against the Pharmacy books in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <BankReconciliationPage />;
}
