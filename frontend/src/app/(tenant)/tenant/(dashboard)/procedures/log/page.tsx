import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureLogPage } from "@/components/tenant/features/procedures/ProcedureLogPage";

export const metadata = buildSeoMetadata({
  title: "Log",
  description: "Review and manage log in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureLogPage />;
}

