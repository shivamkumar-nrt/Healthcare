import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankScanPage } from "@/components/tenant/features/blood-bank/BloodBankScanPage";

export const metadata = buildSeoMetadata({
  title: "Scan Blood QR",
  description: "Scan a blood unit or component QR label in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <BloodBankScanPage initialToken={token} />;
}
