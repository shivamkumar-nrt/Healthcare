import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientHomePage } from "@/components/tenant/features/patient-portal/PatientHomePage";

export const metadata = buildSeoMetadata({
  title: "Patient",
  description: "Access patient through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PatientHomePage />
    </Suspense>
  );
}

