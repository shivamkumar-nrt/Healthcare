import { WarehouseFormPage } from "@/components/tenant/features/pharmacy/WarehouseFormPage";

export const metadata = {
  title: "Edit Warehouse",
  description:
    "Edit a pharmacy warehouse in the Pharmacy workspace of Klinivate EMR.",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WarehouseFormPage warehouseId={id} />;
}
