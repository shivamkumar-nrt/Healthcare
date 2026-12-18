import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Dashboard workspace of Klinivate EMR.",
  isProtected: true,
});

// redirect to overview
import { redirect } from "next/navigation";

export default function DashboardPage() {
  redirect("/dashboard/overview");
}

