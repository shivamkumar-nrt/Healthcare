import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDisposalDetailPage } from "@/components/tenant/features/blood-bank/BloodBankDisposalDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Disposal",
  description: "Review a blood disposal and its timeline in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankDisposalDetailPage disposalId={id} />;
}
