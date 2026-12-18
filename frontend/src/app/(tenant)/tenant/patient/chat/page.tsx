import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientChatPage } from "@/components/tenant/features/patient-portal/PatientChatPage";

export const metadata = buildSeoMetadata({
  title: "Chat",
  description: "Access chat through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PatientChatPage />
    </Suspense>
  );
}

