import { PharmacyFormPage } from "@/components/tenant/features/pharmacy/PharmacyFormPage";

export const metadata = {
  title: "Edit Pharmacy",
  description: "Edit a pharmacy location in the Pharmacy workspace of Klinivate EMR.",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PharmacyFormPage pharmacyId={id} />;
}
