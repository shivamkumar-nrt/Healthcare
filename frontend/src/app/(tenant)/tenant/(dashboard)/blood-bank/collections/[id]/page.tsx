import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankCollectionDetailPage } from "@/components/tenant/features/blood-bank/BloodBankCollectionDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Collection Details",
  description: "Review a blood collection in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankCollectionDetailPage id={id} />;
}
