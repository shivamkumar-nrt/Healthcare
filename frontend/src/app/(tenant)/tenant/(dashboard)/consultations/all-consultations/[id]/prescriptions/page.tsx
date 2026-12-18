import { redirect } from "next/navigation";

import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Consultation Record",
  description: "Review the consultation record in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

// The Prescription Pad page is gone (27-10-2026): the consultation record shows
// the prescription, so old links land there.
export default async function RoutePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/consultations/all-consultations/${id}/view`);
}
