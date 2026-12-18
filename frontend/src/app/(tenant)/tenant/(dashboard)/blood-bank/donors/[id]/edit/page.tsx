import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDonorFormPage } from "@/components/tenant/features/blood-bank/BloodBankDonorFormPage";

export const metadata = buildSeoMetadata({
  title: "Edit Blood Donor",
  description: "Update a blood donor record in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankDonorFormPage id={id} />;
}
