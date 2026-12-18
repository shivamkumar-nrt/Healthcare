import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePackagesPage } from "@/components/tenant/features/procedures/ProcedurePackagesPage";

export const metadata = buildSeoMetadata({
  title: "Create Package",
  description: "Review and manage create package in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedurePackagesPage initialModalRoute="/procedure-master/packages/add" />;
}
