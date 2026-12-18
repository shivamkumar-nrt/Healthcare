import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDonorProfilePage } from "@/components/tenant/features/blood-bank/BloodBankDonorProfilePage";

export const metadata = buildSeoMetadata({
  title: "Blood Donor Profile",
  description: "Donor eligibility, donation history and screenings in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankDonorProfilePage id={id} />;
}
