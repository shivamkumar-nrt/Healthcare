import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTransferDetailPage } from "@/components/tenant/features/blood-bank/BloodBankTransferDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Transfer",
  description: "Review a blood transfer, its components and timeline in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankTransferDetailPage transferId={id} />;
}
