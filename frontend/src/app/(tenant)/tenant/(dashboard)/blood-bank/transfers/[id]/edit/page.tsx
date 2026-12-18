import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTransferFormPage } from "@/components/tenant/features/blood-bank/BloodBankTransferFormPage";

export const metadata = buildSeoMetadata({
  title: "Edit Blood Transfer",
  description: "Edit a draft blood transfer in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankTransferFormPage id={id} />;
}
