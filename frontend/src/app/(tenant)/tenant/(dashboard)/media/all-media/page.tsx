import { buildSeoMetadata } from "@/lib/seo";
import { AllMediaPage } from "@/components/tenant/features/media/AllMediaPage";

export const metadata = buildSeoMetadata({
  title: "All Media",
  description: "Review and manage all media in the Media workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <AllMediaPage />;
}

