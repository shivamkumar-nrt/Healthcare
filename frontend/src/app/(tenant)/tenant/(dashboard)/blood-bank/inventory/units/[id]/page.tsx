import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankUnitPage } from "@/components/tenant/features/blood-bank/BloodBankUnitPage";

export const metadata = buildSeoMetadata({
  title: "Blood Unit Traceability",
  description: "Trace a blood unit from donor to disposal in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankUnitPage unitId={id} />;
}
