import { buildSeoMetadata } from "@/lib/seo";
import { QuickPrescribePage } from "@/components/tenant/features/consultations/QuickPrescribePage";

export const metadata = buildSeoMetadata({
  title: "Prescription Details",
  description: "Review and manage prescription details in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <QuickPrescribePage />;
}

