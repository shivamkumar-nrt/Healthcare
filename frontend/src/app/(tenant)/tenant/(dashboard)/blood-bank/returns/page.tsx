import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankReturnPage } from "@/components/tenant/features/blood-bank/BloodBankReturnPage";

export const metadata = buildSeoMetadata({
  title: "Blood Returns",
  description: "Record and evaluate returned blood units in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankReturnPage />
    </Suspense>
  );
}
