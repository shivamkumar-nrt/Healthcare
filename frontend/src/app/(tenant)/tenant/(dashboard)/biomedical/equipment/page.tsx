import { buildSeoMetadata } from "@/lib/seo";
import { EquipmentRegisterPage } from "@/components/tenant/features/biomedical/EquipmentRegisterPage";

export const metadata = buildSeoMetadata({
  title: "Equipment Register",
  description: "Equipment Register in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <EquipmentRegisterPage />;
}
