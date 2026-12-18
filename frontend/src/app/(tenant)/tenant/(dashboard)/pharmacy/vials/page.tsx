import { buildSeoMetadata } from "@/lib/seo";
import { OpenVialsPage } from "@/components/tenant/features/pharmacy/OpenVialsPage";

export const metadata = buildSeoMetadata({
  title: "Open Vials",
  description:
    "Track pierced vials, beyond-use dates and wastage in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <OpenVialsPage />;
}
