import { ViewWarehousePage } from "@/components/tenant/features/pharmacy/ViewWarehousePage";

export const metadata = {
  title: "Warehouse Details",
  description:
    "Review pharmacy warehouse details in the Pharmacy workspace of Klinivate EMR.",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ViewWarehousePage warehouseId={id} />;
}
