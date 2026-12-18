import { buildSeoMetadata } from "@/lib/seo";
import { TallyLedgerMapPage } from "@/components/tenant/features/pharmacy/TallyLedgerMapPage";

export const metadata = buildSeoMetadata({
  title: "Tally Ledger Map",
  description:
    "Control the ledger names the Tally export writes in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TallyLedgerMapPage />;
}
