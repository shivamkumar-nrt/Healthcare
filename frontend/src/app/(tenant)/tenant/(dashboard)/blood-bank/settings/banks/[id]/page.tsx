import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankBanksDetailPage } from "@/components/tenant/features/blood-bank/BloodBankBanksDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Details",
  description: "View a blood bank and its storage locations in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankBanksDetailPage id={id} />;
}
