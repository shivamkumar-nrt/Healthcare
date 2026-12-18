import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankBankFormPage } from "@/components/tenant/features/blood-bank/BloodBankBankFormPage";

export const metadata = buildSeoMetadata({
  title: "Edit Blood Bank",
  description: "Update a blood bank in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankBankFormPage id={id} />;
}
