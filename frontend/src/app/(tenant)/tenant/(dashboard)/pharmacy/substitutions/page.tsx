import { buildSeoMetadata } from "@/lib/seo";
import { SubstitutionsPage } from "@/components/tenant/features/pharmacy/SubstitutionsPage";

export const metadata = buildSeoMetadata({
  title: "Substitutions",
  description:
    "Maintain the doctor-approved substitution list in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SubstitutionsPage />;
}
