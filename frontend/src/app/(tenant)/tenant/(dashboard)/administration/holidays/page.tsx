import { buildSeoMetadata } from "@/lib/seo";
import { HolidayManagementPage } from "@/components/tenant/features/settings/HolidayManagementPage";

export const metadata = buildSeoMetadata({
  title: "Holidays",
  description:
    "Review and manage clinic holidays and closures in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <HolidayManagementPage />;
}
