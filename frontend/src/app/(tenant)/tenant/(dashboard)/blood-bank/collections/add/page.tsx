import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankCollectionAddPage } from "@/components/tenant/features/blood-bank/BloodBankCollectionAddPage";

export const metadata = buildSeoMetadata({
  title: "New Blood Collection",
  description: "Start a donor blood collection in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ donorId?: string | string[] }>;
}) {
  const { donorId } = await searchParams;
  const id = Array.isArray(donorId) ? donorId[0] : donorId;
  return <BloodBankCollectionAddPage initialDonorId={id ?? ""} />;
}
