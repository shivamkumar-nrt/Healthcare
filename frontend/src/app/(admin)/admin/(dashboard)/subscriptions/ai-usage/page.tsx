import { AiUsageAdminPage } from "@/components/admin/pages/subscriptions/AiUsageAdminPage";

export const metadata = {
  title: "AI Usage",
  description: "Review tenant AI usage and pricing.",
};

export default function Page() {
  return <AiUsageAdminPage />;
}
