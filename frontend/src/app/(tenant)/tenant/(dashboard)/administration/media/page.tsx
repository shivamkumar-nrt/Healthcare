import { buildSeoMetadata } from "@/lib/seo";
import { AllMediaPage } from "@/components/tenant/features/media/AllMediaPage";

export const metadata = buildSeoMetadata({
  title: "Media",
  description: "Review and manage media in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <AllMediaPage />;
}

