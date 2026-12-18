import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRecordPage } from "@/components/tenant/features/procedures/ProcedureRecordPage";

export const metadata = buildSeoMetadata({
  title: "Procedure Record",
  description:
    "Document a performed procedure and collect the therapist, floor-manager and doctor sign-offs.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureRecordPage />;
}
