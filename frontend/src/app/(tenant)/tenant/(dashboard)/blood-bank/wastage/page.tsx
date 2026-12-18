import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankWastagePage } from "@/components/tenant/features/blood-bank/BloodBankWastagePage";

export const metadata = buildSeoMetadata({
  title: "Blood Wastage",
  description: "Record and approve blood wastage in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankWastagePage />
    </Suspense>
  );
}
