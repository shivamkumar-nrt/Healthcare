import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankInventoryDetailPage } from "@/components/tenant/features/blood-bank/BloodBankInventoryDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Component",
  description: "Review a blood component, its QR label and lifecycle in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankInventoryDetailPage componentId={id} />;
}
