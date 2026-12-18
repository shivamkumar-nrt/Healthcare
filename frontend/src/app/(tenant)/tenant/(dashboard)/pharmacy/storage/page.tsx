import { buildSeoMetadata } from "@/lib/seo";
import { StorageLocationsPage } from "@/components/tenant/features/pharmacy/StorageLocationsPage";

export const metadata = buildSeoMetadata({
  title: "Storage & Picking",
  description:
    "Lay out rooms, racks and shelves, print shelf labels, and walk the near-expiry picking sheet in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <StorageLocationsPage />;
}
