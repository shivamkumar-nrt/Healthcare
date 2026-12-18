import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientBookPage } from "@/components/tenant/features/patient-portal/PatientBookPage";

export const metadata = buildSeoMetadata({
  title: "Book",
  description: "Access book through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PatientBookPage />
    </Suspense>
  );
}

