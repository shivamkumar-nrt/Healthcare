import { buildSeoMetadata } from "@/lib/seo";
import { DischargeAuthorizationsPage } from "@/components/tenant/features/insurance/DischargeAuthorizationsPage";

export const metadata = buildSeoMetadata({
  title: "Discharge Authorizations",
  description: "Finalize the cashless authorization against the actual discharge bill, linked back to the originating pre-authorization, in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DischargeAuthorizationsPage />;
}
