import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankReportViewerPage } from "@/components/tenant/features/blood-bank/BloodBankReportViewerPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Report",
  description: "Run and export a Blood Bank report in Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  return (
    <Suspense fallback={null}>
      <BloodBankReportViewerPage reportKey={key} />
    </Suspense>
  );
}
