import { buildSeoMetadata } from "@/lib/seo";
import { QuickPrescribePage } from "@/components/tenant/features/consultations/QuickPrescribePage";

export const metadata = buildSeoMetadata({
  title: "Pad",
  description: "Review and manage pad in the Quick Prescribe workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <QuickPrescribePage />;
}

