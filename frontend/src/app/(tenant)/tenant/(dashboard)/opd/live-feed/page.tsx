import { buildSeoMetadata } from "@/lib/seo";
import { LiveFeedPage } from "@/components/tenant/features/opd/LiveFeedPage";

export const metadata = buildSeoMetadata({
  title: "Live Feed",
  description: "Review and manage live feed in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <LiveFeedPage />;
}

