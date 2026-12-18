import { buildSeoMetadata } from "@/lib/seo";
import { ViewERPatientPage } from "@/components/tenant/features/emergency/ViewERPatientPage";

export const metadata = buildSeoMetadata({
  title: "Patient Details",
  description: "Review and manage patient details in the Emergency workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViewERPatientPage id={id} />;
}

