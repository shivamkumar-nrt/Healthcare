import { buildSeoMetadata } from "@/lib/seo";
import { SampleTrackingPage } from "@/components/tenant/features/lab/SampleTrackingPage";

export const metadata = buildSeoMetadata({
  title: "Sample Tracking",
  description: "Review and manage sample tracking in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SampleTrackingPage />;
}

