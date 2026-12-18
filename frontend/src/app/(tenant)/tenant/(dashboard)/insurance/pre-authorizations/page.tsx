import { buildSeoMetadata } from "@/lib/seo";
import { PreAuthorizationsPage } from "@/components/tenant/features/insurance/PreAuthorizationsPage";

export const metadata = buildSeoMetadata({
  title: "Pre-Authorizations",
  description: "Request and track cashless treatment authorization from the insurer/TPA before or during admission, in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PreAuthorizationsPage />;
}
