import { buildSeoMetadata } from "@/lib/seo";
import { ViewAdmissionPage } from "@/components/tenant/features/ipd/ViewAdmissionPage";

export const metadata = buildSeoMetadata({
  title: "Admission Details",
  description: "Review and manage admission details in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViewAdmissionPage id={id} />;
}

