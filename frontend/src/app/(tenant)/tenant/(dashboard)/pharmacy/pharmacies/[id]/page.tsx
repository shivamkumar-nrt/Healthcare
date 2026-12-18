import { ViewPharmacyPage } from "@/components/tenant/features/pharmacy/ViewPharmacyPage";

export const metadata = {
  title: "Pharmacy Details",
  description: "Review pharmacy location details in the Pharmacy workspace of Klinivate EMR.",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViewPharmacyPage pharmacyId={id} />;
}
