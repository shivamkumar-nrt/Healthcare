import { buildSeoMetadata } from "@/lib/seo";
import { ContractsPage } from "@/components/tenant/features/biomedical/ContractsPage";

export const metadata = buildSeoMetadata({
  title: "AMC / CMC Contracts",
  description: "AMC / CMC Contracts in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ContractsPage />;
}
