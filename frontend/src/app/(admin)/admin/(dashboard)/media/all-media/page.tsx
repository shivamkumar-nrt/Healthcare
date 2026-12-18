import { buildSeoMetadata } from "@/lib/seo";
import { AllMediaPage } from "@/components/admin/pages/media/AllMediaPage";

export const metadata = buildSeoMetadata({
  title: "All Media",
  description: "Manage all media in the Media area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <AllMediaPage />;
}

