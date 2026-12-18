import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientEMRPage } from "@/components/tenant/features/patient-portal/PatientEMRPage";

export const metadata = buildSeoMetadata({
  title: "EMR",
  description: "Access emr through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  // The page reads `?tab=` to open a section directly, so it needs the same
  // suspense boundary the home route uses for useSearchParams().
  return (
    <Suspense fallback={null}>
      <PatientEMRPage />
    </Suspense>
  );
}

