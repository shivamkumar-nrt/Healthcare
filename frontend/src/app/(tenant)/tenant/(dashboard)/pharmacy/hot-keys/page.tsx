import { buildSeoMetadata } from "@/lib/seo";
import { HotKeysPage } from "@/components/tenant/features/pharmacy/HotKeysPage";

export const metadata = buildSeoMetadata({
  title: "Hot Keys",
  description: "Keyboard shortcuts the Pharmacy counter is driven from in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <HotKeysPage />;
}
