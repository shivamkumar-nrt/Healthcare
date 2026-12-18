import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankRequestFormPage } from "@/components/tenant/features/blood-bank/BloodBankRequestFormPage";

export const metadata = buildSeoMetadata({
  title: "Edit Blood Request",
  description: "Edit a draft blood request in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankRequestFormPage id={id} />;
}
