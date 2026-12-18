import { redirect } from "next/navigation";

import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Patient Journey",
  description: "Review and manage patient details in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

// See patients/page.tsx: the canonical route lives under `all-patients`.
export default async function RoutePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/patients/all-patients/${id}`);
}
