import { buildSeoMetadata } from "@/lib/seo";
import { DataMigrationPage } from "@/components/tenant/features/pharmacy/DataMigrationPage";

export const metadata = buildSeoMetadata({
  title: "Data Migration",
  description:
    "Load supplier, item, stock and opening balance files from a previous pharmacy system into Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DataMigrationPage />;
}
