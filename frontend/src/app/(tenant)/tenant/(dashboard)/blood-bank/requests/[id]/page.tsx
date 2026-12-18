import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankRequestDetailPage } from "@/components/tenant/features/blood-bank/BloodBankRequestDetailPage";

export const metadata = buildSeoMetadata({
  title: "Blood Request Details",
  description: "Review a blood request and its cross-matches, reservations and issues in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BloodBankRequestDetailPage id={id} />;
}
