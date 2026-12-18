import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePackagesPage } from "@/components/tenant/features/procedures/ProcedurePackagesPage";

export const metadata = buildSeoMetadata({
  title: "Packages",
  description: "Review and manage packages in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedurePackagesPage />;
}

