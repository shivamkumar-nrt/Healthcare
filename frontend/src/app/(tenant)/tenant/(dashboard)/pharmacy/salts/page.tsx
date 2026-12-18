import { buildSeoMetadata } from "@/lib/seo";
import { SaltMasterPage } from "@/components/tenant/features/pharmacy/masters/SaltMasterPage";

export const metadata = buildSeoMetadata({
  title: "Salts & Molecules",
  description: "The molecule master behind generic substitution in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SaltMasterPage />;
}
